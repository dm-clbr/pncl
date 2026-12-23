import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  handler: null as unknown as (request: Request) => Promise<Response>,
  requireAdmin: vi.fn(),
  rpc: vi.fn(),
  getUser: vi.fn(),
  fetch: vi.fn(),
}));

vi.mock("https://deno.land/std@0.177.0/http/server.ts", () => ({
  serve: (handler: typeof state.handler) => { state.handler = handler; },
}));
vi.mock("https://deno.land/x/jose@v5.2.0/index.ts", () => ({
  importPKCS8: async () => ({}),
  SignJWT: class {
    setProtectedHeader() { return this; }
    setIssuer() { return this; }
    setSubject() { return this; }
    setAudience() { return this; }
    setIssuedAt() { return this; }
    setExpirationTime() { return this; }
    async sign() { return "test-assertion"; }
  },
}));
vi.mock("../../supabase/functions/_shared/adminAuth.ts", () => ({
  requireAdmin: state.requireAdmin,
  AdminAuthError: class extends Error {},
}));
vi.mock("../../supabase/functions/_shared/onboarding.ts", () => ({
  getEmailDomain: () => "thepncl.com",
  isValidReferrerUserId: (id: string) => id === "10000000-0000-4000-8000-000000000001",
}));
vi.mock("../../supabase/functions/_shared/logger.ts", () => ({ logOnboarding: vi.fn() }));

const userId = "10000000-0000-4000-8000-000000000001";
const email = "agent@thepncl.com";
const offboardedAt = "2026-12-14T18:00:00.000Z";
const googleUser = { id: "google-user-id", primaryEmail: email, orgUnitPath: "/Sales Reps", archived: false, isMailboxSetup: true };
const archived = { ...googleUser, orgUnitPath: "/Offboarded", archived: true };
const success = { offboardedAt, googleMove: "moved", googleArchive: "archived" };
const failed = { offboardedAt, googleMove: "failed", googleArchive: "failed" };

function mockDirectory(user: Record<string, unknown> | null, moveStatus = 200, readBack = archived) {
  state.fetch.mockImplementation(async (input: string, init: RequestInit) => {
    const url = new URL(input);
    if (url.hostname === "oauth2.googleapis.com") {
      return Response.json({ access_token: "test-token" });
    }

    if (init.method === "PUT") {
      expect(url.pathname).toBe(`/admin/directory/v1/users/${googleUser.id}`);
      return Response.json(archived, { status: moveStatus });
    }
    if (url.pathname === `/admin/directory/v1/users/${googleUser.id}`) {
      return Response.json(readBack);
    }

    expect(url.pathname).toBe(`/admin/directory/v1/users/${encodeURIComponent(email)}`);
    return Response.json(user, { status: user ? 200 : 404 });
  });
}

const offboard = () => state.handler(new Request("https://example.invalid/admin-offboard-agent", {
  method: "POST",
  body: JSON.stringify({ userId, email: "ignored@thepncl.com", orgUnitPath: "/ignored" }),
}));

const directoryWrites = () => state.fetch.mock.calls.filter(([, init]) => init?.method === "PUT");

beforeEach(async () => {
  vi.resetModules();
  vi.resetAllMocks();
  vi.stubGlobal("Deno", { env: { get: () => "test-config" } });
  vi.stubGlobal("fetch", state.fetch);
  state.requireAdmin.mockResolvedValue({
    user: { id: "admin" },
    userClient: { rpc: state.rpc },
    adminClient: { auth: { admin: { getUserById: state.getUser } } },
  });
  state.rpc.mockResolvedValue({ data: offboardedAt, error: null });
  state.getUser.mockResolvedValue({ data: { user: { email } }, error: null });
  await import("../../supabase/functions/admin-offboard-agent/index");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("admin agent offboarding", () => {
  it("revokes portal access then archives and moves the verified Google user by ID", async () => {
    mockDirectory(googleUser);
    expect(await (await offboard()).json()).toEqual(success);
    expect(state.rpc).toHaveBeenCalledExactlyOnceWith("offboard_portal_agent", { p_user_id: userId });
    expect(state.rpc.mock.invocationCallOrder[0]).toBeLessThan(state.fetch.mock.invocationCallOrder[0]);
    expect(directoryWrites()).toHaveLength(1);
    expect(JSON.parse(directoryWrites()[0][1].body)).toEqual({ archived: true, orgUnitPath: "/Offboarded" });
  });

  it("leaves Google untouched when portal authorization fails", async () => {
    state.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "Full admin access is required." } });
    expect((await offboard()).status).toBe(403);
    expect(state.fetch).not.toHaveBeenCalled();
  });

  it.each([
    [{ ...googleUser, primaryEmail: "someone-else@thepncl.com" }, "failed"],
    [{ ...googleUser, isAdmin: true }, "failed"],
    [{ ...googleUser, isDelegatedAdmin: true }, "failed"],
    [{ ...googleUser, isMailboxSetup: false }, "failed"],
    [archived, "moved"],
    [null, "not_found"],
  ] as const)("does not write to Google for %o", async (user, googleMove) => {
    mockDirectory(user);
    expect(await (await offboard()).json()).toEqual({
      offboardedAt, googleMove, googleArchive: googleMove === "moved" ? "archived" : googleMove,
    });
    expect(directoryWrites()).toHaveLength(0);
  });

  it("archives a previously moved account, then retries without another write", async () => {
    mockDirectory({ ...googleUser, orgUnitPath: "/Offboarded" });
    expect(await (await offboard()).json()).toEqual(success);
    expect(JSON.parse(directoryWrites()[0][1].body)).toEqual({ archived: true });
    mockDirectory(archived);
    expect(await (await offboard()).json()).toEqual(success);
    expect(directoryWrites()).toHaveLength(1);
  });

  it("only moves a previously archived user", async () => {
    mockDirectory({ ...googleUser, archived: true, isMailboxSetup: false });
    expect(await (await offboard()).json()).toEqual(success);
    expect(JSON.parse(directoryWrites()[0][1].body)).toEqual({ orgUnitPath: "/Offboarded" });
  });

  it("reports an archived user separately from active and suspended accounts", async () => {
    const { getWorkspaceUser, resolveGoogleWorkspaceStatus } = await import("../../supabase/functions/_shared/googleWorkspace");
    mockDirectory({ ...archived, suspended: true });
    const user = await getWorkspaceUser(email);
    expect(resolveGoogleWorkspaceStatus(user ?? undefined).status).toBe("archived");
  });

  it("rechecks a stale Directory read without repeating the archive write", async () => {
    vi.useFakeTimers();
    mockDirectory(googleUser);
    const normal = state.fetch.getMockImplementation()!;
    let reads = 0;
    state.fetch.mockImplementation(async (input: string, init: RequestInit) => {
      if (!init.method && input.includes(googleUser.id) && ++reads === 1) return Response.json(googleUser);
      return normal(input, init);
    });
    const pending = offboard();
    await vi.runAllTimersAsync();
    expect(await (await pending).json()).toEqual(success);
    expect(reads).toBe(2);
    expect(directoryWrites()).toHaveLength(1);
  });

  it.each([
    { ...archived, archived: false },
    { ...archived, orgUnitPath: "/Sales Reps" },
    { ...archived, id: "other" },
    { ...archived, primaryEmail: "other@thepncl.com" },
  ])("requires confirmed archive, identity and OU after an accepted write (%o)", async readBack => {
    vi.useFakeTimers();
    mockDirectory(googleUser, 200, readBack);
    const pending = offboard();
    await vi.runAllTimersAsync();
    expect(await (await pending).json()).toEqual(failed);
    expect(directoryWrites()).toHaveLength(1);
  });

  it("never deletes or strips a license if Google denies the archive", async () => {
    mockDirectory(googleUser, 403);
    expect(await (await offboard()).json()).toEqual(failed);
    expect(state.fetch.mock.calls.filter(([input]) => !String(input).includes("oauth2.googleapis.com"))
      .map(([, init]) => init.method ?? "GET")).toEqual(["GET", "PUT"]);
  });

  it("reports a failed move separately so it can be retried after portal offboarding", async () => {
    mockDirectory(googleUser, 503);
    expect(await (await offboard()).json()).toEqual(failed);
    mockDirectory(googleUser);
    expect(await (await offboard()).json()).toEqual(success);
    expect(directoryWrites()).toHaveLength(2);
  });
});
