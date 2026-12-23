import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { AdminAuthError, requireAdmin } from "../_shared/adminAuth.ts";
import { errorResponse, handleCors, jsonResponse } from "../_shared/cors.ts";
import { archiveWorkspaceUser } from "../_shared/googleWorkspace.ts";
import { logOnboarding } from "../_shared/logger.ts";
import { isValidReferrerUserId } from "../_shared/onboarding.ts";

serve(async (req) => {
  const cors = handleCors(req);
  if (cors) return cors;
  if (req.method !== "POST") return errorResponse("Method not allowed", 405);

  try {
    const { user: admin, adminClient, userClient } = await requireAdmin(req);
    const payload = await req.json().catch(() => null);
    const userId = typeof payload?.userId === "string" ? payload.userId.trim() : "";
    if (!isValidReferrerUserId(userId)) {
      return errorResponse("Valid user id is required", 400, "invalid_request");
    }

    // Preserve the portal revocation if the Workspace step needs a retry.
    // The RPC rechecks the live admin session and is safe to call again.
    const { data: offboardedAt, error } = await userClient.rpc("offboard_portal_agent", { p_user_id: userId });
    if (error?.code === "42501") return errorResponse(error.message, 403, "forbidden");
    if (error?.code === "22023") return errorResponse(error.message, 400, "invalid_target");
    if (error || typeof offboardedAt !== "string") throw new Error("Portal offboarding could not be confirmed");

    try {
      const { data, error: lookupError } = await adminClient.auth.admin.getUserById(userId);
      if (lookupError || !data.user?.email) throw new Error("Unable to load the agent's work email");

      const googleArchive = await archiveWorkspaceUser(data.user.email);
      // Older portal clients use googleMove to offer retries.
      const googleMove = googleArchive === "archived" ? "moved" : "not_found";
      logOnboarding("admin_agent_offboarded", { adminId: admin.id, userId, googleMove, googleArchive });
      return jsonResponse({ offboardedAt, googleMove, googleArchive });
    } catch (error) {
      logOnboarding("admin_offboard_workspace_failed", {
        adminId: admin.id,
        userId,
        error: error instanceof Error ? error.message : "Unknown error",
      }, "error");
      return jsonResponse({ offboardedAt, googleMove: "failed", googleArchive: "failed" });
    }
  } catch (error) {
    if (error instanceof AdminAuthError) return errorResponse(error.message, error.status, error.code);
    logOnboarding("admin_offboard_agent_failed", {
      error: error instanceof Error ? error.message : "Unknown error",
    }, "error");
    return errorResponse("Unable to confirm offboarding. Try again.", 500, "offboard_failed");
  }
});
