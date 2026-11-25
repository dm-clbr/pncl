import { fireEvent, render, screen, waitFor, cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import AdminEditProfileModal from "./AdminEditProfileModal";
import { updateUserProfileFields, type AdminUserPortalProfile } from "@/lib/admin-api";

vi.mock("@/lib/admin-api", () => ({ updateUserProfileFields: vi.fn() }));
vi.mock("@/lib/portal-profile", () => ({ resolveCountyForZip: vi.fn().mockResolvedValue(null), US_STATES: ["UT"] }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("Admin agent designation", () => {
  it("defaults to overriding the entire downline when the designation changes", async () => {
    vi.mocked(updateUserProfileFields).mockResolvedValue({ message: "Profile updated." });
    const onSaved = vi.fn();
    render(<AdminEditProfileModal userId="agent-1" userName="Test Agent" profile={{ firstName: "Test", lastName: "Agent" } as AdminUserPortalProfile} accessToken="test-token" onClose={vi.fn()} onSaved={onSaved} />);
    expect(screen.getByLabelText("Agent designation")).toHaveValue("loa");
    fireEvent.change(screen.getByLabelText("Agent designation"), { target: { value: "ibo" } });
    expect(screen.getByRole("checkbox", { name: "Apply to the entire downline" })).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(updateUserProfileFields).toHaveBeenCalledWith("test-token", expect.objectContaining({
      userId: "agent-1",
      cascadeDesignation: true,
      fields: expect.objectContaining({ agentDesignation: "ibo" }),
    }));
  });

  it("can save an individual exception for an agent without a profile", async () => {
    vi.mocked(updateUserProfileFields).mockResolvedValue({ message: "Profile updated." });
    render(<AdminEditProfileModal userId="agent-1" userName="Test Agent" profile={null} agentDesignation="ibo" accessToken="test-token" onClose={vi.fn()} onSaved={vi.fn()} />);
    expect(screen.getByLabelText("Agent designation")).toHaveValue("ibo");
    fireEvent.change(screen.getByLabelText("Agent designation"), { target: { value: "loa" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Apply to the entire downline" }));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(updateUserProfileFields).toHaveBeenCalledWith("test-token", {
      userId: "agent-1",
      cascadeDesignation: false,
      fields: { agentDesignation: "loa" },
    }));
  });

  it("does not overwrite designation during an unrelated profile edit", async () => {
    vi.mocked(updateUserProfileFields).mockResolvedValue({ message: "Profile updated." });
    render(<AdminEditProfileModal userId="agent-1" userName="Test Agent" profile={{ firstName: "Test", lastName: "Agent", agentDesignation: "ibo" } as AdminUserPortalProfile} accessToken="test-token" onClose={vi.fn()} onSaved={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(updateUserProfileFields).toHaveBeenCalledOnce());
    expect(vi.mocked(updateUserProfileFields).mock.calls[0][1].fields).not.toHaveProperty("agentDesignation");
    expect(vi.mocked(updateUserProfileFields).mock.calls[0][1]).not.toHaveProperty("cascadeDesignation");
  });
});
