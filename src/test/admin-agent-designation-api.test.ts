import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  handler: null as unknown as (request: Request) => Promise<Response>,
  requireAdmin: vi.fn(),
  rpc: vi.fn(),
  from: vi.fn(),
}));

vi.mock("https://deno.land/std@0.177.0/http/server.ts", () => ({
  serve: (handler: typeof state.handler) => { state.handler = handler; },
}));
vi.mock("../../supabase/functions/_shared/adminAuth.ts", () => ({
  requireAdmin: state.requireAdmin,
  AdminAuthError: class extends Error { status = 403; code = "forbidden"; },
}));
vi.mock("../../supabase/functions/_shared/onboarding.ts", () => ({ getEmailDomain: () => "thepncl.com" }));
vi.mock("../../supabase/functions/_shared/usZipCounty.ts", () => ({ lookupCountyFromZip: () => "Test County" }));

import { AdminAuthError } from "../../supabase/functions/_shared/adminAuth";
import "../../supabase/functions/admin-update-user-profile/index";

const userId = "b0000000-0000-0000-0000-000000000001";
const adminId = "a0000000-0000-0000-0000-000000000001";

const saveProfile = (fields: Record<string, unknown>, scope: Record<string, unknown> = {}) =>
  state.handler(new Request("https://example.invalid", {
    method: "POST",
    body: JSON.stringify({ userId, fields, ...scope }),
  }));

beforeEach(() => {
  vi.resetAllMocks();
  state.requireAdmin.mockResolvedValue({ user: { id: adminId }, adminClient: { rpc: state.rpc, from: state.from } });
  state.rpc.mockResolvedValue({ data: { updated: true, downlineUpdated: 3 }, error: null });
});

describe("admin designation changes", () => {
  it("cascades when the admin form selects the downline and reports the number changed", async () => {
    const response = await saveProfile({ agentDesignation: "ibo" }, { cascadeDesignation: true });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ message: "Profile updated. 3 downline designations updated." });
    expect(state.rpc).toHaveBeenCalledWith("admin_save_portal_profile", {
      p_admin_id: adminId,
      p_user_id: userId,
      p_domain: "thepncl.com",
      p_profile_updates: {},
      p_designation: "ibo",
      p_cascade_designation: true,
    });
  });

  it("sends an individual exception and avoids requiring a profile for it", async () => {
    state.rpc.mockResolvedValue({ data: { updated: true, downlineUpdated: 0 }, error: null });
    const response = await saveProfile({ agentDesignation: "loa" }, { cascadeDesignation: false });

    expect(response.status).toBe(200);
    expect(state.from).not.toHaveBeenCalled();
    expect(state.rpc).toHaveBeenCalledWith("admin_save_portal_profile", expect.objectContaining({
      p_designation: "loa",
      p_cascade_designation: false,
    }));
  });

  it("keeps legacy designation saves individual until the updated form is loaded", async () => {
    state.rpc.mockResolvedValue({ data: { updated: true, downlineUpdated: 0 }, error: null });
    const response = await saveProfile({ agentDesignation: "loa" });

    expect(response.status).toBe(200);
    expect(state.rpc).toHaveBeenCalledWith("admin_save_portal_profile", expect.objectContaining({
      p_designation: "loa",
      p_cascade_designation: false,
    }));
  });

  it("saves ordinary profile fields without supplying a designation", async () => {
    const query = {
      select: () => query,
      eq: () => query,
      maybeSingle: async () => ({ data: null, error: null }),
    };
    state.from.mockReturnValue(query);
    state.rpc.mockResolvedValue({ data: { updated: true, downlineUpdated: 0 }, error: null });

    const response = await saveProfile({ firstName: "Test", lastName: "Agent", addressZip: "55555" });

    expect(response.status).toBe(200);
    expect(state.rpc).toHaveBeenCalledWith("admin_save_portal_profile", expect.objectContaining({
      p_profile_updates: { first_name: "Test", last_name: "Agent", address_zip: "55555", county: "Test County" },
      p_designation: null,
    }));
  });

  it("rejects an invalid cascade option and prevents a non-admin from saving", async () => {
    expect((await saveProfile({ agentDesignation: "loa" }, { cascadeDesignation: "false" })).status).toBe(400);
    state.requireAdmin.mockRejectedValue(new AdminAuthError("Full admin access required", 403, "forbidden"));
    expect((await saveProfile({ agentDesignation: "loa" })).status).toBe(403);
    expect(state.rpc).not.toHaveBeenCalled();
  });
});
