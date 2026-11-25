import { validateAgentDesignation } from "../_shared/agentDesignation.ts";
import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { AdminAuthError, requireAdmin } from "../_shared/adminAuth.ts";
import { errorResponse, handleCors, jsonResponse } from "../_shared/cors.ts";
import { logOnboarding } from "../_shared/logger.ts";
import { getEmailDomain } from "../_shared/onboarding.ts";
import { lookupCountyFromZip } from "../_shared/usZipCounty.ts";

const US_STATE_CODES = new Set([
  "AL", "AK", "AZ", "AR", "CA", "CO", "CT", "DE", "FL", "GA", "HI", "ID", "IL", "IN", "IA", "KS", "KY", "LA", "ME", "MD", "MA", "MI", "MN", "MS", "MO", "MT", "NE", "NV", "NH", "NJ", "NM", "NY", "NC", "ND", "OH", "OK", "OR", "PA", "RI", "SC", "SD", "TN", "TX", "UT", "VT", "VA", "WA", "WV", "WI", "WY",
]);

/** Editable portal_profiles columns, keyed by the camelCase payload field. */
const EDITABLE_FIELDS: Record<string, string> = {
  firstName: "first_name",
  lastName: "last_name",
  shirtSize: "shirt_size",
  poloShirtSize: "polo_shirt_size",
  hoodieSize: "hoodie_size",
  waistSize: "waist_size",
  shoeSize: "shoe_size",
  addressLine1: "address_line1",
  addressCity: "address_city",
  addressState: "address_state",
  addressZip: "address_zip",
  npn: "npn",
  eoPolicyNumber: "eo_policy_number",
};

serve(async (req) => {
  const cors = handleCors(req);
  if (cors) return cors;

  if (req.method !== "POST") {
    return errorResponse("Method not allowed", 405);
  }

  try {
    const { adminClient, user: adminUser } = await requireAdmin(req);
    const body = await req.json();

    const userId = typeof body.userId === "string" ? body.userId.trim() : "";
    if (!userId) {
      return errorResponse("userId is required", 400, "invalid_payload");
    }

    const fields = body.fields;
    if (!fields || typeof fields !== "object") {
      return errorResponse("fields is required", 400, "invalid_payload");
    }

    const updates: Record<string, unknown> = {};
    for (const [key, column] of Object.entries(EDITABLE_FIELDS)) {
      if (!(key in fields)) continue;
      const value = (fields as Record<string, unknown>)[key];
      if (value !== null && typeof value !== "string") {
        return errorResponse(`${key} must be a string or null`, 400, "invalid_payload");
      }
      updates[column] = typeof value === "string" ? value.trim() || null : null;
    }

    if ("stateLicenses" in (fields as Record<string, unknown>)) {
      const stateLicenses = (fields as Record<string, unknown>).stateLicenses;
      if (
        !Array.isArray(stateLicenses)
        || stateLicenses.some((state) => typeof state !== "string")
      ) {
        return errorResponse("stateLicenses must be an array of strings", 400, "invalid_payload");
      }
      updates.state_licenses = [...new Set(stateLicenses.map((state) => state.trim().toUpperCase()).filter(Boolean))].sort();
    }

    if ("stateLicenseNumbers" in (fields as Record<string, unknown>)) {
      const value = (fields as Record<string, unknown>).stateLicenseNumbers;
      if (!value || typeof value !== "object" || Array.isArray(value)) {
        return errorResponse("stateLicenseNumbers must be an object", 400, "invalid_payload");
      }
      const normalized: Record<string, string> = {};
      for (const [rawState, rawNumber] of Object.entries(value as Record<string, unknown>)) {
        const state = rawState.trim().toUpperCase();
        const number = typeof rawNumber === "string" ? rawNumber.trim() : "";
        if (!US_STATE_CODES.has(state) || !number) {
          return errorResponse("Each state license must include a state code and license number", 400, "invalid_payload");
        }
        normalized[state] = number;
      }
      updates.state_license_numbers = normalized;
      updates.state_licenses = Object.keys(normalized).sort();
    }

    const hasDesignation = "agentDesignation" in fields;
    const designation = hasDesignation ? validateAgentDesignation(fields.agentDesignation) : undefined;
    const hasProfileUpdates = Object.keys(updates).length > 0;
    if (!hasProfileUpdates && !hasDesignation) {
      return errorResponse("No editable fields provided", 400, "invalid_payload");
    }
    if ("cascadeDesignation" in body && (!hasDesignation || typeof body.cascadeDesignation !== "boolean")) {
      return errorResponse("cascadeDesignation must be a boolean paired with agentDesignation", 400, "invalid_payload");
    }

    if (updates.first_name === null || updates.last_name === null) {
      return errorResponse("First and last name cannot be empty", 400, "invalid_payload");
    }

    if (hasProfileUpdates) {
      const { data: existing, error: existingError } = await adminClient
        .from("portal_profiles")
        .select("address_zip")
        .eq("user_id", userId)
        .maybeSingle();
      if (existingError) throw new Error(existingError.message);

      const zipForCounty = typeof updates.address_zip === "string" ? updates.address_zip : existing?.address_zip;
      if (zipForCounty && /^\d{5}$/.test(zipForCounty.trim())) {
        const county = lookupCountyFromZip(zipForCounty.trim());
        if (!county) {
          return errorResponse("Unable to determine county from that ZIP code", 400, "invalid_payload");
        }
        updates.county = county;
      }
    }

    const { data: result, error } = await adminClient.rpc("admin_save_portal_profile", {
      p_admin_id: adminUser.id,
      p_user_id: userId,
      p_domain: getEmailDomain(),
      p_profile_updates: updates,
      p_designation: designation ?? null,
      // Older admin tabs lack the scope control and must keep their individual-save behavior.
      p_cascade_designation: body.cascadeDesignation === true,
    });
    if (error) throw new Error(error.message);
    if (!result) throw new Error("Unable to save profile");
    if (!result.updated) return jsonResponse({ message: "No changes to save." });

    logOnboarding("admin_user_profile_updated", {
      userId,
      adminUserId: adminUser.id,
      downlineUpdated: result.downlineUpdated,
    });

    const count: number = result.downlineUpdated;
    const message = count > 0
      ? `Profile updated. ${count} downline ${count === 1 ? "designation" : "designations"} updated.`
      : "Profile updated.";
    return jsonResponse({ message });
  } catch (error) {
    if (error instanceof AdminAuthError) {
      return errorResponse(error.message, error.status, error.code);
    }
    const message = error instanceof Error ? error.message : "Unable to update profile";
    logOnboarding("admin_update_user_profile_failed", { error: message }, "error");
    return errorResponse(message, 400, "update_failed");
  }
});
