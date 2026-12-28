import type {
  SupabaseClient,
  User,
} from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { loadPortalTeamScope } from "../_shared/portalHierarchyData.ts";
import {
  type PortalTeamStats,
  sanitizePortalTeamStats,
  type TeamStatsPeriod,
} from "../_shared/portalTeamStats.ts";

export async function guestTeamStats(
  adminClient: SupabaseClient,
  user: User,
  period: TeamStatsPeriod,
) {
  // Browser input NEVER supplies a member list or viewer identity. Hub owns the hierarchy.
  const { ids } = await loadPortalTeamScope(adminClient, user.id);
  if (!ids.length) return ({ state: "no_hierarchy" });
  const key = Deno.env.get("PNCL_INTEGRATION_KEY");
  const snapshotUrl = Deno.env.get("LEADSPPLY_SNAPSHOT_URL");
  if (!key || !snapshotUrl) throw Error();
  const url = new URL(snapshotUrl);
  if (
    url.protocol !== "https:" ||
    url.hostname !== "lhxvbtiepsuohunfmnkm.supabase.co" ||
    url.pathname !== "/functions/v1/pncl-agent-snapshot" || url.username ||
    url.password || url.search || url.hash || url.port
  ) {
    throw Error();
  }
  url.pathname = "/functions/v1/pncl-team-stats";
  const signal = AbortSignal.timeout(20000);
  let result: PortalTeamStats | null = null;
  // Bound upstream batches; one deadline covers the whole request.
  for (let offset = 0; offset < ids.length; offset += 500) {
    const batch = ids.slice(offset, offset + 500);
    const upstream = await fetch(url, {
      method: "POST",
      redirect: "error",
      signal,
      headers: {
        "Content-Type": "application/json",
        "X-PNCL-Integration-Key": key,
      },
      body: JSON.stringify({ pnclUserIds: batch, period }),
    });
    if (!upstream.ok) throw new Error("Upstream unavailable");
    const clean = sanitizePortalTeamStats(
      await upstream.json(),
      batch,
      period as TeamStatsPeriod,
    );
    if (!result) result = clean;
    else {
      if (
        result.period.from !== clean.period.from ||
        result.period.to !== clean.period.to
      ) throw new Error("Period changed");
      result.people.push(...clean.people);
    }
  }
  return result;
}
