import type {
  SupabaseClient,
  User,
} from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { guestTodos } from "./guestTodos.ts";
import { guestDashboard } from "./guestDashboard.ts";
import { guestCalendar } from "./guestCalendar.ts";
import { guestTeamStats } from "./guestTeamStats.ts";
import { loadPortalHierarchy } from "../_shared/portalHierarchyData.ts";
import { mapCarrierRecord } from "../_shared/portalCarriers.ts";
import { mapIncentiveRecord } from "../_shared/portalIncentives.ts";
import { mapBrandAssetRecord } from "../_shared/portalBrandAssets.ts";
import { mapTicketRecord } from "../_shared/portalTickets.ts";
import { listUserDocumentRequests } from "../_shared/documentRequests.ts";
import { loadLeadSpplyUserIds } from "../_shared/leadspplyAccountLinks.ts";
import { sanitizeLeadSpplySnapshot } from "../_shared/leadspplySnapshot.ts";

// All reads are fixed on the server. No PostgREST query, role or subject from the guest.
export async function readHub(
  db: SupabaseClient,
  user: User,
  resource: string,
  key: string,
  leads: string,
) {
  const id = user.id;
  const own = async (table: string, fields: string, owner = "user_id") =>
    (await db.from(table).select(fields).eq(owner, id).throwOnError()).data ??
      [];
  const published = async (table: string) =>
    (await db.from(table).select("*").eq("published", true).order("sort_order")
      .throwOnError()).data ?? [];
  switch (resource) {
    case "portal_profiles":
      return own(
        resource,
        "user_id,first_name,last_name,agent_number,profile_photo_path,created_at,updated_at,comp_level,npn,state_licenses",
      );
    case "portal_agent_designations":
      return own(resource, "designation");
    case "portal_direct_deposit_forms":
    case "portal_w9_forms":
      return own(resource, "user_id,signed_at");
    case "portal_profile_documents":
      return own(resource, "id,label,created_at,mime_type,size_bytes");
    case "portal_clients":
      return own(
        resource,
        "id,primary_first_name,primary_last_name,date_met,created_at,updated_at",
        "agent_user_id",
      );
    case "portal_disclosure_acknowledgments":
      return own(resource, "disclosure_id,content_version");
    case "portal_disclosures":
    case "portal_pay_policy_entries":
      return published(resource);
    case "portal_state_availability":
      return (await db.from(resource).select(
        "state_code,state_name,status,created_at,updated_at",
      ).order("state_name").throwOnError()).data;
    case "list-portal-dashboard-tabs":
      return guestDashboard(db, user);
    case "get-portal-google-calendar":
      return guestCalendar(db, user);
    case "list-portal-todos":
      return guestTodos(db, user);
    case "get-portal-hierarchy":
      return loadPortalHierarchy(db, id);
    case "get-portal-team-stats?period=week":
      return guestTeamStats(db, user, "week");
    case "get-portal-team-stats?period=month":
      return guestTeamStats(db, user, "month");
    case "get-portal-team-stats?period=last30":
      return guestTeamStats(db, user, "last30");
    case "list-portal-tickets":
      return {
        tickets:
          (await db.from("portal_tickets").select("*").eq("user_id", id).order(
            "created_at",
            { ascending: false },
          ).throwOnError()).data?.map(mapTicketRecord),
      };
    case "list-portal-carriers":
      return {
        carriers: (await published("portal_carriers")).map(mapCarrierRecord)
          .map((
            { id, carrier, companyNumber, eAppLabel, eAppUrl, section },
          ) => ({ id, carrier, companyNumber, eAppLabel, eAppUrl, section })),
      };
    case "list-portal-incentives":
      return {
        incentives: (await published("portal_incentives")).map(
          mapIncentiveRecord,
        ),
      };
    case "list-portal-brand-assets":
      return {
        assets: (await published("portal_brand_assets")).map(
          mapBrandAssetRecord,
        ),
      };
    case "get-portal-ica-status": {
      const { data } = await db.from("portal_ica_signatures").select(
        "signed_at,ica_version",
      ).eq("user_id", id).maybeSingle().throwOnError();
      return {
        ica: data
          ? {
            userId: id,
            signedAt: data.signed_at,
            icaVersion: data.ica_version,
          }
          : null,
        requiresResign: user.user_metadata.ica_resign_required === true,
      };
    }
    case "list-portal-comp-attachments":
      return {
        attachments: (await db.from("portal_comp_attachments").select(
          "id,title,status,assigned_at,signed_at",
        ).eq("user_id", id).throwOnError()).data?.map((row) => ({
          id: row.id,
          title: row.title,
          status: row.status,
          assignedAt: row.assigned_at,
          signedAt: row.signed_at,
          documentUrl: null,
        })),
      };
    case "portal-document-requests":
      return {
        requests: (await listUserDocumentRequests(db, id)).map((r) => ({
          id: r.id,
          title: r.campaign.title,
          description: r.campaign.description,
          assignedAt: r.assigned_at,
          signedAt: r.signed_at,
        })),
      };
    case "get-leadspply-snapshot": {
      if ((await loadLeadSpplyUserIds([id], key)).get(id) !== leads) {
        throw Error();
      }
      const res = await fetch(
        "https://lhxvbtiepsuohunfmnkm.supabase.co/functions/v1/pncl-agent-snapshot",
        {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(20000),
          headers: {
            "Content-Type": "application/json",
            "X-PNCL-Integration-Key": key,
          },
          body: JSON.stringify({ pnclUserId: id }),
        },
      );
      if (!res.ok) throw Error();
      return sanitizeLeadSpplySnapshot(await res.json());
    }
  }
}
