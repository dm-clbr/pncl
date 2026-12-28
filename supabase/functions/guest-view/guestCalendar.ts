import type {
  SupabaseClient,
  User,
} from "https://esm.sh/@supabase/supabase-js@2.49.1";

export async function guestCalendar(adminClient: SupabaseClient, user: User) {
  const [
    { data: connection, error: connectionError },
    { data: events, error: eventsError },
  ] = await Promise.all([
    adminClient
      .from("portal_google_calendar_connections")
      .select(
        "status,scope,connected_at,last_synced_at,sync_window_end,last_error_code",
      )
      .eq("user_id", user.id)
      .maybeSingle(),
    adminClient
      .from("portal_google_calendar_events")
      .select(
        "id,title,starts_at,ends_at,start_date,end_date,is_all_day,calendar_context,cached_at",
      )
      .eq("user_id", user.id)
      .limit(10),
  ]);
  if (connectionError) throw new Error(connectionError.message);
  if (eventsError) throw new Error(eventsError.message);

  return ({
    connection: connection
      ? {
        status: connection.status,
        scope: connection.scope,
        connectedAt: connection.connected_at,
        lastSyncedAt: connection.last_synced_at,
        syncWindowEnd: connection.sync_window_end,
        lastErrorCode: connection.last_error_code,
      }
      : null,
    events: (events ?? []).map((event) => ({
      id: event.id,
      title: event.title,
      startsAt: event.starts_at,
      endsAt: event.ends_at,
      startDate: event.start_date,
      endDate: event.end_date,
      allDay: event.is_all_day,
      calendarContext: event.calendar_context,
      joinUrl: null,
      cachedAt: event.cached_at,
    })),
  });
}
