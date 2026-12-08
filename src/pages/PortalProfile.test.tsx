import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import PortalOnboardingProvider from "@/components/portal/PortalOnboardingProvider";
import PortalProfile from "@/pages/PortalProfile";
import type { PortalProfile as PortalProfileRow } from "@/lib/portal-profile";
import type { PortalTodo } from "@/lib/portal-todos";

const profileRow = {
  id: "profile-1",
  user_id: "agent-1",
  first_name: "Porter",
  last_name: "Gerlach",
  phone_number: "5555550100",
  recovery_email: "porter@example.com",
  address_line1: "1400 Sherman Ave",
  address_city: "Saint Paul",
  address_state: "MN",
  address_zip: "55104",
  county: "Ramsey",
  shirt_size: "L",
  polo_shirt_size: "L",
  hoodie_size: "XL",
  waist_size: "34",
  shoe_size: "11",
  agent_number: 10428,
  comp_level: 4,
  npn: "1234567",
  profile_photo_path: null,
  recovery_email_sync_status: "synced",
  updated_at: "2026-09-01T00:00:00.000Z",
} as unknown as PortalProfileRow;

let fetchResult: () => Promise<PortalProfileRow | null> = () => Promise.resolve(profileRow);
const toastError = vi.fn();

// One frozen session object: the page reloads the profile on every new `user`
// identity, so a fresh literal per render would refetch in a loop.
const authValue = {
  user: { id: "agent-1", email: "porter@thepncl.com", app_metadata: {}, user_metadata: {} },
  session: null,
  signOut: vi.fn(),
};

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => authValue,
  isEmailConfirmed: () => true,
}));

vi.mock("@/lib/portal-profile", async () => {
  const actual = await vi.importActual<typeof import("@/lib/portal-profile")>(
    "@/lib/portal-profile",
  );
  return {
    ...actual,
    fetchAgentDesignation: () => Promise.resolve("ibo"),
    fetchPortalProfile: () => fetchResult(),
    resolveCountyForZip: () => Promise.resolve("Ramsey"),
    getProfilePhotoUrl: (path?: string | null, updatedAt?: string) =>
      path ? `https://storage.example/${path}?v=${encodeURIComponent(updatedAt ?? "")}` : null,
  };
});

// Mutable so one test can put a signed form on the Documents tab.
let w9State = { w9: null as unknown, submitted: false, loading: false };
let directDepositState = { directDeposit: null as unknown, submitted: false, loading: false };
let icaState = { ica: null as unknown, submitted: false, loading: false };

vi.mock("@/hooks/usePortalW9", () => ({
  usePortalW9: () => w9State,
}));
vi.mock("@/hooks/usePortalDirectDeposit", () => ({
  usePortalDirectDeposit: () => directDepositState,
}));
vi.mock("@/hooks/usePortalIca", () => ({
  usePortalIca: () => icaState,
}));
vi.mock("@/lib/portal-direct-deposit", async () => {
  const actual = await vi.importActual<typeof import("@/lib/portal-direct-deposit")>(
    "@/lib/portal-direct-deposit",
  );
  return { ...actual, getDirectDepositPdfUrl: () => Promise.resolve("https://files.test/dd.pdf") };
});
let todoRows: PortalTodo[] = [];

vi.mock("@/hooks/usePortalTodos", () => ({
  usePortalTodos: () => ({ todos: todoRows, loading: false, error: null, reload: vi.fn() }),
}));

vi.mock("@/hooks/usePortalCarriers", () => ({ usePortalCarriers: () => ({ carriers: [] }) }));
vi.mock("@/lib/portal-messages", () => ({ refreshPortalUser: () => Promise.resolve(null) }));

vi.mock("@/components/PortalCarrierCredentials", () => ({ default: () => <div /> }));
vi.mock("@/components/PortalLicensingSection", () => ({ default: () => <div /> }));
vi.mock("@/components/PortalProfileDocumentsSection", () => ({ default: () => <div /> }));
vi.mock("@/components/PortalSureLcLinks", () => ({ default: () => <div /> }));
vi.mock("@/components/PortalTeamDashboard", () => ({ default: () => <div /> }));
vi.mock("@/lib/analytics", () => ({ trackPageView: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: (...args: unknown[]) => toastError(...args) } }));

// jsdom ships HTMLDialogElement without showModal, close or the open
// reflection (same stand-in as src/pages/PortalDashboard.test.tsx).
beforeAll(() => {
  const proto = HTMLDialogElement.prototype;
  if (!("open" in proto)) {
    Object.defineProperty(proto, "open", {
      configurable: true,
      get(this: HTMLDialogElement) {
        return this.hasAttribute("open");
      },
      set(this: HTMLDialogElement, value: boolean) {
        if (value) this.setAttribute("open", "");
        else this.removeAttribute("open");
      },
    });
  }
  proto.showModal = function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  proto.close = function close(this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event("close"));
  };
});

function renderProfile() {
  return render(
    <MemoryRouter>
      <PortalOnboardingProvider><PortalProfile /></PortalOnboardingProvider>
    </MemoryRouter>,
  );
}

describe("portal profile details tab", () => {
  beforeEach(() => {
    fetchResult = () => Promise.resolve(profileRow);
    toastError.mockReset();
    w9State = { w9: null, submitted: false, loading: false };
    directDepositState = { directDeposit: null, submitted: false, loading: false };
    icaState = { ica: null, submitted: false, loading: false };
  });

  it("shows the loading state until the profile arrives", async () => {
    let release: (value: PortalProfileRow) => void = () => {};
    const pendingProfile = new Promise<PortalProfileRow>((resolve) => { release = resolve; });
    fetchResult = () => pendingProfile;

    renderProfile();
    expect(screen.getByText("Loading profile...")).toBeInTheDocument();

    release(profileRow);
    expect(await screen.findByLabelText(/^First name/)).toBeInTheDocument();
  });

  it("updates the business card portrait when the saved profile photo syncs", async () => {
    renderProfile();
    expect(await screen.findByLabelText("Branded initials placeholder for Porter Gerlach")).toBeInTheDocument();

    const syncedPhotoPath = "agent-1/mirror/813065aa-5477-4801-81a3-3333acdf1eb7.webp";
    const updatedAt = "2026-09-02T00:00:00.000Z";
    fetchResult = () => Promise.resolve({ ...profileRow, profile_photo_path: syncedPhotoPath, updated_at: updatedAt });
    fireEvent(window, new Event("profile-sync-updated"));

    const portrait = await screen.findByRole("img", { name: "Profile portrait of Porter Gerlach" });
    expect(portrait).toHaveAttribute("src", `https://storage.example/${syncedPhotoPath}?v=${encodeURIComponent(updatedAt)}`);
  });

  it("keeps the form and reports the failure when the profile cannot be loaded", async () => {
    fetchResult = () => Promise.reject(new Error("Unable to load profile."));

    renderProfile();

    expect(await screen.findByLabelText(/^First name/)).toBeInTheDocument();
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Unable to load profile."));
  });

  it("shows the account designation before a profile has been created", async () => {
    fetchResult = () => Promise.resolve(null);

    renderProfile();

    expect(await screen.findByText("IBO", { exact: true })).toBeInTheDocument();
  });

  it("renders the populated details tab as tabs, panes and a save bar", async () => {
    renderProfile();

    expect(await screen.findByRole("tablist", { name: "Profile sections" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Profile details", selected: true })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Carrier logins", selected: false })).toBeInTheDocument();

    for (const title of ["Profile photo", "Contact", "Address", "Apparel"]) {
      expect(screen.getByRole("heading", { name: title })).toBeInTheDocument();
    }

    expect(screen.getByLabelText(/^First name/)).toHaveValue("Porter");
    const phone = screen.getByLabelText(/^Phone number/);
    expect(phone).toHaveAttribute("type", "tel");
    expect(phone).toHaveAttribute("autocomplete", "tel");
    const zip = screen.getByLabelText(/^ZIP code/);
    expect(zip).toHaveAttribute("inputmode", "numeric");
    expect(zip).toHaveAttribute("autocomplete", "postal-code");
    expect(screen.getByLabelText(/^Personal recovery email/)).toHaveAttribute("type", "email");
    expect(screen.getByLabelText("Shoe size").tagName).toBe("SELECT");
    expect(await screen.findByText("Ramsey")).toBeInTheDocument();

    // The save bar is disabled until the form differs from the saved profile.
    expect(screen.getByRole("button", { name: "Save profile" })).toBeDisabled();
    expect(screen.getByText("All changes saved")).toBeInTheDocument();

    // An edit arms it.
    const firstName = screen.getByLabelText(/^First name/);
    fireEvent.change(firstName, { target: { value: "Porters" } });
    expect(screen.getByRole("button", { name: "Save profile" })).toBeEnabled();
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument();

    // A difference savePortalProfile normalises away is not a difference:
    // the trim and the lower-case have to be on both sides of the compare,
    // or the bar stays armed forever after a save.
    fireEvent.change(firstName, { target: { value: " Porter " } });
    fireEvent.change(screen.getByLabelText(/^Personal recovery email/), {
      target: { value: "Porter@Example.com" },
    });
    expect(screen.getByRole("button", { name: "Save profile" })).toBeDisabled();
    expect(screen.getByText("All changes saved")).toBeInTheDocument();

    // Sign out stays reachable on the page, never in the bottom tab bar.
    expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Portal sections" })).toBeInTheDocument();
  });

  it("shows onboarding as the dock capsule and opens the checklist from it", async () => {
    const todo = (id: string, completed: boolean): PortalTodo => ({
      id,
      title: id,
      description: "",
      href: "/portal",
      external: false,
      actionLabel: "Open",
      phase: "on_board",
      completionType: "admin",
      completed,
    });
    todoRows = [todo("a", true), todo("b", true), todo("c", false), todo("d", false)];
    try {
      renderProfile();

      const capsule = await screen.findByRole("button", {
        name: /2 of 4 steps complete.*open the checklist/,
      });
      expect(capsule).toHaveTextContent("On-Board");
      expect(capsule).toHaveTextContent("Next: c");

      fireEvent.click(capsule);
      const panel = document.querySelector("dialog.pdock-panel") as HTMLDialogElement;
      expect(panel).toHaveAttribute("open");
      // The checklist's own bar keeps its name on the widget itself: ARIA
      // cannot name a generic element, so a label on a wrapper div is dropped.
      const bar = screen.getByRole("progressbar", { name: "Onboarding progress" });
      expect(bar).toHaveAttribute("aria-valuenow", "50");
    } finally {
      todoRows = [];
    }
  });

  it("opens the team tab panel", async () => {
    renderProfile();

    fireEvent.click(await screen.findByRole("tab", { name: "Team" }));
    expect(screen.getByRole("tabpanel", { name: "Team" })).toBeInTheDocument();
  });

  it("opens the carrier logins tab panel", async () => {
    renderProfile();

    fireEvent.click(await screen.findByRole("tab", { name: "Carrier logins" }));
    expect(screen.getByRole("tabpanel", { name: "Carrier logins" })).toBeInTheDocument();
  });

  it("opens the licensing tab panel", async () => {
    renderProfile();

    fireEvent.click(await screen.findByRole("tab", { name: "Licensing" }));
    expect(screen.getByRole("tabpanel", { name: "Licensing" })).toBeInTheDocument();
  });

  // The licensing and uploads markup itself is asserted against the real
  // components in src/components/PortalProfileSections.test.tsx, since both are
  // mocked out above to keep this page test off the network.

  it("renders a signed form as a row with a PDF chip and its date", async () => {
    icaState = {
      ica: { legalName: "Porter Gerlach", signedAt: "2026-09-04T12:00:00.000Z" },
      submitted: true,
      loading: false,
    };
    directDepositState = {
      directDeposit: {
        legalName: "Porter Gerlach",
        signedAt: "2026-09-06T12:00:00.000Z",
        pdfPath: "agent-1/dd.pdf",
      },
      submitted: true,
      loading: false,
    };

    renderProfile();
    fireEvent.click(await screen.findByRole("tab", { name: "Documents" }));

    const directDeposit = await screen.findByRole("link", { name: /Direct deposit request/ });
    expect(directDeposit).toHaveAttribute("href", "https://files.test/dd.pdf");
    expect(directDeposit).toHaveTextContent("Submitted on September 6, 2026 for Porter Gerlach.");
    expect(directDeposit).toHaveTextContent("PDF");

    // No PDF URL (no session here), so the ICA row falls back to its route.
    expect(
      screen.getByRole("link", { name: /Independent Contractor Agreement/ }),
    ).toHaveAttribute("href", "/portal/ica");
    expect(screen.queryByText("No documents yet")).not.toBeInTheDocument();
  });

  it("opens the documents tab on the saved forms empty state", async () => {
    renderProfile();

    fireEvent.click(await screen.findByRole("tab", { name: "Documents" }));
    expect(screen.getByRole("heading", { name: "Saved documents" })).toBeInTheDocument();
    expect(screen.getByText("No documents yet")).toBeInTheDocument();

    // All three routes the paragraph used to carry stay reachable from here.
    for (const [name, href] of [
      ["Sign your agreement", "/portal/ica"],
      ["Submit your W-9", "/portal/w9"],
      ["Direct deposit form", "/portal/direct-deposit"],
    ]) {
      expect(screen.getByRole("link", { name })).toHaveAttribute("href", href);
    }
  });
});
