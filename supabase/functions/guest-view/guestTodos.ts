import type {
  SupabaseClient,
  User,
} from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { isSigningDocumentKind } from "../_shared/onboardingSigningRules.ts";
import { supportingFilesForFlow } from "../_shared/onboardingAttachments.ts";
import { documentRequestTodos } from "../_shared/documentRequests.ts";
import { canonicalStepSlug } from "../_shared/onboardingEditorRules.ts";
import { loadFlowRules } from "../_shared/onboardingFlowRules.ts";
import { filterAgentTodos } from "../_shared/agentDesignation.ts";
import { loadAgentDesignations } from "../_shared/portalAgentDesignations.ts";
import {
  computeAutoCompletionSets,
  getCompletedTodosFromMetadata,
  isTodoCompleteForUser,
  mapPortalTodoForUser,
  type PortalTodoRecord,
} from "../_shared/portalTodos.ts";
import { signingRowsForUser } from "../_shared/signingRollout.ts";
import { userHasCompAttachment } from "../_shared/portalCompAttachments.ts";
import { mergeDocumentChecklist } from "../_shared/documentChecklist.ts";

export async function guestTodos(adminClient: SupabaseClient, user: User) {
  const { data, error } = await adminClient
    .from("portal_todos")
    .select("*")
    .eq("published", true)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true });

  if (error) {
    throw new Error(error.message);
  }

  const designations = await loadAgentDesignations(adminClient, [user.id]);
  const designation = designations.get(user.id) ?? "loa";
  const { rules } = await loadFlowRules(adminClient, designation);
  const signing = await signingRowsForUser(
    adminClient,
    (data ?? []) as PortalTodoRecord[],
    user.id,
  );
  const rows = filterAgentTodos(
    signing.rows.filter((row) => row.published),
    designations.get(user.id),
  );
  const hasComp = signing.enabled ||
    !rows.some((row) => row.slug === "comp_agreement") ||
    await userHasCompAttachment(adminClient, user.id);
  const visibleRows =
    (hasComp ? rows : rows.filter((row) => row.slug !== "comp_agreement"))
      .filter((row) => row.content_type !== "signing_document");
  const autoKeys = new Set(
    visibleRows
      .filter((row) => row.completion_type === "auto" && row.auto_key)
      .map((row) => row.auto_key as string),
  );

  const autoSets = await computeAutoCompletionSets(adminClient, autoKeys, [
    user.id,
  ]);
  const completedMetadata = getCompletedTodosFromMetadata(
    user.user_metadata as Record<string, unknown> | undefined,
  );

  const visibleSlugs = new Set(visibleRows.map((row) => row.slug));
  const todos = visibleRows.map((row) => ({
    uploadedSigning: signing.enabled,
    ...mapPortalTodoForUser(
      {
        ...row,
        href: (!isSigningDocumentKind(row.content_type ?? "") &&
          row.flow_content?.[designation]?.url) || row.href,
        external: !isSigningDocumentKind(row.content_type ?? "") &&
            row.flow_content?.[designation]?.url
          ? true
          : row.external,
      },
      isTodoCompleteForUser(row, user.id, completedMetadata, autoSets),
    ),
    supportingFiles: supportingFilesForFlow(
      row.slug,
      row.flow_content?.attachments,
      designation,
    ),
    prerequisites: (rules.prerequisites[canonicalStepSlug(row.slug)] ?? []).map(
      (id) =>
        visibleRows.find((row) => canonicalStepSlug(row.slug) === id)?.slug ??
          id,
    ).filter((id) => visibleSlugs.has(id)),
  }));
  const rank = (id: string) => {
    const index = rules.portalOrder.indexOf(canonicalStepSlug(id));
    return index < 0 ? 10000 : index;
  };
  todos.sort((a, b) => rank(a.id) - rank(b.id));
  const documentOrder = {
    ...rules,
    portalOrder: [
      ...rules.portalOrder,
      ...rows.map((row) => canonicalStepSlug(row.slug)).filter((slug) =>
        !rules.portalOrder.includes(slug)
      ),
    ],
  };
  return ({
    todos: mergeDocumentChecklist(
      todos,
      await documentRequestTodos(adminClient, user.id),
      documentOrder,
    ),
  });
}
