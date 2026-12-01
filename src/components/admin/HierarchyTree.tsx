import { useMemo, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import type { AssistHierarchyNode, HierarchyNode } from "@/lib/admin-api";
import { AdminUserAvatar } from "@/components/admin/AdminUserAvatar";

function formatEffectiveDate(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function collectExpandableIds(roots: Array<{ id: string; children: HierarchyNode[] | AssistHierarchyNode[] }>): Set<string> {
  const ids = new Set<string>();

  function walk(node: { id: string; children: HierarchyNode[] | AssistHierarchyNode[] }) {
    if (node.children.length > 0) {
      ids.add(node.id);
      node.children.forEach(walk);
    }
  }

  roots.forEach(walk);
  return ids;
}

function HierarchyTreeNode({
  node,
  depth,
  expandedIds,
  selectedNodeId,
  assistView,
  renderMetrics,
  onToggle,
  onSelect,
}: {
  node: HierarchyNode | AssistHierarchyNode;
  depth: number;
  expandedIds: Set<string>;
  selectedNodeId: string | null;
  assistView?: boolean;
  renderMetrics?: (node: HierarchyNode | AssistHierarchyNode) => ReactNode;
  onToggle: (nodeId: string) => void;
  onSelect: (nodeId: string) => void;
}) {
  const hasChildren = node.children.length > 0;
  const expanded = expandedIds.has(node.id);
  const selected = selectedNodeId === node.id;
  const fullNode = node as HierarchyNode;
  const label = assistView
    ? node.isPartnerGroup
      ? (node as AssistHierarchyNode).members?.map((member) => member.name).join(" & ") ?? "Business partners"
      : (node as AssistHierarchyNode).name
    : fullNode.name;

  return (
    <li className="admin-tree-item">
      <div className={`admin-tree-row${selected ? " admin-tree-row-selected" : ""}`}>
        {hasChildren ? (
          <button
            type="button"
            className="admin-tree-toggle"
            aria-expanded={expanded}
            aria-label={expanded ? `Collapse ${label}` : `Expand ${label}`}
            onClick={() => onToggle(node.id)}
          >
            {expanded ? (
              <ChevronDown size={14} aria-hidden="true" />
            ) : (
              <ChevronRight size={14} aria-hidden="true" />
            )}
          </button>
        ) : (
          <span className="admin-tree-toggle-spacer" aria-hidden="true" />
        )}

        {assistView ? (
          <button
            type="button"
            className="admin-tree-select"
            aria-label={`View hierarchy details for ${label}`}
            onClick={() => onSelect(node.id)}
          >
            {node.isPartnerGroup ? (
              <>
                <div className="admin-hierarchy-tile-avatars admin-tree-avatars">
                  {((node as AssistHierarchyNode).members ?? []).map((member) => (
                    <AdminUserAvatar
                      key={member.id}
                      name={member.name}
                      size="sm"
                    />
                  ))}
                </div>
                <span className="admin-tree-name">{label}</span>
                <span className="admin-tree-meta">
                  NPN {(node as AssistHierarchyNode).members?.map((member) => member.npn ?? "—").join(" · ")}
                </span>
              </>
            ) : (
              <>
                <AdminUserAvatar
                  name={(node as AssistHierarchyNode).name}
                  size="sm"
                />
                <span className="admin-tree-name">{label}</span>
                <span className="admin-tree-meta">NPN {(node as AssistHierarchyNode).npn ?? "—"}</span>
              </>
            )}
            {hasChildren && (
              <span className="admin-tree-count">{node.children.reduce((n, child) => n + (child.members?.length ?? 1), 0)} direct</span>
            )}
          </button>
        ) : (
          <button type="button" className="admin-tree-select" onClick={() => onSelect(node.id)}>
          {node.isPartnerGroup ? (
            <>
              <div className="admin-hierarchy-tile-avatars admin-tree-avatars">
                {(fullNode.members ?? []).map((member) => (
                  <AdminUserAvatar
                    key={member.id}
                    name={member.name}
                    email={member.email}
                    profilePhotoPath={member.profilePhotoPath}
                    profileUpdatedAt={member.profileUpdatedAt}
                    size="sm"
                  />
                ))}
              </div>
              <span className="admin-tree-name">
                {fullNode.members?.map((member) => member.agentDesignation
                  ? `${member.name} (${member.agentDesignation.toUpperCase()})`
                  : member.name).join(" & ") || label}
              </span>
              <span className="admin-badge assist">Partners</span>
            </>
          ) : (
            <>
              <span className="admin-tree-name">{label}</span>
              <span className="admin-tree-meta">
                {fullNode.agentDesignation && `${fullNode.agentDesignation.toUpperCase()} · `}
                Tier {fullNode.compLevel ?? "—"}{fullNode.compLevel != null ? "%" : ""}
                {formatEffectiveDate(fullNode.compLevelEffectiveAt)
                  ? ` · effective ${formatEffectiveDate(fullNode.compLevelEffectiveAt)}`
                  : ""}
              </span>
              {fullNode.role === "admin" && <span className="admin-badge">Admin</span>}
            </>
          )}
          {renderMetrics?.(node)}
          {hasChildren && (
            <span className="admin-tree-count">
              {node.children.reduce((n, child) => n + (child.members?.length ?? 1), 0)} direct
            </span>
          )}
          </button>
        )}
      </div>

      {hasChildren && expanded && (
        <ul className="admin-tree-children" style={{ "--depth": depth + 1 } as React.CSSProperties}>
          {node.children.map((child) => (
            <HierarchyTreeNode
              key={child.id}
              node={child}
              depth={depth + 1}
              expandedIds={expandedIds}
              selectedNodeId={selectedNodeId}
              assistView={assistView}
            renderMetrics={renderMetrics}
              onToggle={onToggle}
              onSelect={onSelect}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

interface HierarchyTreeProps {
  tree: HierarchyNode[] | AssistHierarchyNode[];
  selectedNodeId: string | null;
  assistView?: boolean;
  renderMetrics?: (node: HierarchyNode | AssistHierarchyNode) => ReactNode;
  onSelectNode: (nodeId: string) => void;
}

export function HierarchyTree({ tree, selectedNodeId, assistView = false, renderMetrics, onSelectNode }: HierarchyTreeProps) {
  const defaultExpanded = useMemo(() => collectExpandableIds(tree), [tree]);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set(defaultExpanded));

  function handleToggle(nodeId: string) {
    setExpandedIds((current) => {
      const next = new Set(current);
      if (next.has(nodeId)) {
        next.delete(nodeId);
      } else {
        next.add(nodeId);
      }
      return next;
    });
  }

  return (
    <div className="admin-hierarchy-tree-wrap">
      <ul className="admin-tree">
        {tree.map((node) => (
          <HierarchyTreeNode
            key={node.id}
            node={node}
            depth={0}
            expandedIds={expandedIds}
            selectedNodeId={selectedNodeId}
            assistView={assistView}
            renderMetrics={renderMetrics}
            onToggle={handleToggle}
            onSelect={onSelectNode}
          />
        ))}
      </ul>
    </div>
  );
}
