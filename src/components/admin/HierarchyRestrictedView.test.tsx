import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { HierarchyAssistDetailModal } from "@/components/admin/HierarchyAssistDetailModal";
import { HierarchyCanvas } from "@/components/admin/HierarchyCanvas";
import { HierarchyTree } from "@/components/admin/HierarchyTree";
import type { AssistHierarchyNode, HierarchyMember, HierarchyNode } from "@/lib/admin-api";

const TREE: AssistHierarchyNode[] = [{
  id: "raychel",
  name: "Raychel Weidler",
  npn: "12345678",
  referrerName: "Upline Agent",
  referrerNpn: "87654321",
  children: [{
    id: "downline",
    name: "Downline Agent",
    npn: null,
    referrerName: "Raychel Weidler",
    referrerNpn: "12345678",
    children: [],
  }],
}];

describe("full admin hierarchy designations", () => {
  const ibo: HierarchyMember = {
    id: "ibo", name: "Alex", agentDesignation: "ibo", compLevel: 85,
    role: "agent", email: "", npn: null, status: null, compLevelEffectiveAt: null,
    profilePhotoPath: null, profileUpdatedAt: null,
  };
  const loa: HierarchyMember = { ...ibo, id: "loa", name: "Bailey", agentDesignation: "loa", compLevel: 70 };
  const tree: HierarchyNode[] = [{
    ...ibo, id: "partners", name: "Alex & Bailey", isPartnerGroup: true,
    agentDesignation: undefined, members: [ibo, loa], children: [{ ...loa, id: "solo", name: "Casey", children: [] }],
  }];

  it("shows the designation with each agent's tier in the chart", () => {
    render(<HierarchyCanvas tree={tree} selectedNodeId={null} onSelectNode={vi.fn()} />);

    expect(screen.getByRole("button", { name: /Alex & Bailey.*85% \(IBO\).*70% \(LOA\)/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Casey.*LOA · Tier 70%/ })).toBeInTheDocument();
  });

  it("shows the designation next to each partner's name in the tree", () => {
    render(<HierarchyTree tree={tree} selectedNodeId={null} onSelectNode={vi.fn()} />);

    expect(screen.getByText("Alex (IBO) & Bailey (LOA)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Casey.*LOA · Tier 70%/ })).toBeInTheDocument();
  });
});

describe("restricted hierarchy view", () => {
  it("renders name and NPN on canvas nodes that open read-only details", () => {
    const onSelect = vi.fn();
    const { container } = render(
      <HierarchyCanvas
        tree={TREE}
        selectedNodeId={null}
        assistView
        onSelectNode={onSelect}
      />,
    );

    expect(screen.getByText("Raychel Weidler")).toBeInTheDocument();
    expect(screen.getByText("NPN 12345678")).toBeInTheDocument();
    expect(container.querySelector(".admin-hierarchy-tile-assist")?.tagName).toBe("BUTTON");
    fireEvent.click(screen.getByRole("button", { name: "View hierarchy details for Raychel Weidler" }));
    expect(onSelect).toHaveBeenCalledWith("raychel");
    expect(container).not.toHaveTextContent(/tier|effective/i);
  });

  it("keeps expand controls and lets assistants inspect nodes in tree view", () => {
    const onSelect = vi.fn();
    const { container } = render(
      <HierarchyTree
        tree={TREE}
        selectedNodeId={null}
        assistView
        onSelectNode={onSelect}
      />,
    );

    expect(screen.getByText("Raychel Weidler")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "View hierarchy details for Raychel Weidler" }));
    expect(onSelect).toHaveBeenCalledWith("raychel");
    expect(container).not.toHaveTextContent(/tier|effective/i);
  });

  it("shows allowed hierarchy details without email or other sensitive fields", () => {
    const onFocusAgent = vi.fn();
    const { container } = render(
      <HierarchyAssistDetailModal
        node={TREE[0]}
        onClose={() => undefined}
        onFocusAgent={onFocusAgent}
      />,
    );

    expect(screen.getByText("12345678")).toBeInTheDocument();
    expect(screen.getByText("Upline Agent")).toBeInTheDocument();
    expect(screen.getByText(/87654321/)).toBeInTheDocument();
    expect(screen.getByText("Direct downline")).toBeInTheDocument();
    expect(screen.getByText("Total downline")).toBeInTheDocument();
    expect(screen.getByText("Downline Agent")).toBeInTheDocument();
    expect(screen.getByText("NPN —")).toBeInTheDocument();
    expect(container).not.toHaveTextContent(/@|email|comp|tier|effective|phone|credential|document|bank/i);

    fireEvent.click(screen.getByRole("button", { name: "Focus on this person" }));
    expect(onFocusAgent).toHaveBeenCalledWith("raychel");
  });
});
