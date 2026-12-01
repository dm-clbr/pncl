import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { resolveAgentDesignation, type AgentDesignation } from "./agentDesignation.ts";

const DESIGNATION_BATCH_SIZE = 100;

export async function loadAgentDesignations(
  adminClient: SupabaseClient,
  userIds: string[],
): Promise<Map<string, AgentDesignation>> {
  const designations = new Map<string, AgentDesignation>();
  // Keep large roster queries within the API's URL length and response row limits.
  for (let offset = 0; offset < userIds.length; offset += DESIGNATION_BATCH_SIZE) {
    const { data, error } = await adminClient
      .from("portal_agent_designations")
      .select("user_id, designation")
      .in("user_id", userIds.slice(offset, offset + DESIGNATION_BATCH_SIZE));
    if (error) throw new Error(error.message);
    for (const row of data ?? []) {
      designations.set(row.user_id, resolveAgentDesignation(row.designation));
    }
  }
  return designations;
}

/** Apply the invite once; retries preserve later admin corrections. */
export async function initializePortalAgentDesignation(
  supabase: SupabaseClient,
  userId: string,
  invitedDesignation: unknown,
): Promise<void> {
  const { error } = await supabase.from("portal_agent_designations").upsert({
    user_id: userId,
    designation: resolveAgentDesignation(invitedDesignation),
  }, { onConflict: "user_id", ignoreDuplicates: true });
  if (error) throw new Error("Unable to assign the invited onboarding designation");
}
