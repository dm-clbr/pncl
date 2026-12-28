import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { HashRouter, Navigate, Outlet, Route, Routes } from "react-router-dom";
import type { Session, User } from "@supabase/supabase-js";
import { GuestAuth } from "@/contexts/AuthContext";
import { getSupabaseClient, getSupabaseConfig } from "@/lib/supabase";
import { TooltipProvider } from "@/components/ui/tooltip";
import PortalOnboardingProvider from "@/components/portal/PortalOnboardingProvider";
import PortalToolLayout from "@/components/portal/PortalToolLayout";
import PortalDashboard from "@/pages/PortalDashboard";
import PortalProfile from "@/pages/PortalProfile";
import PortalTeam from "@/pages/PortalTeam";
import PortalCalendar from "@/pages/PortalCalendar";
import PortalStateMap from "@/pages/PortalStateMap";
import PortalCarrierSheet from "@/pages/PortalCarrierSheet";
import PortalBrandAssets from "@/pages/PortalBrandAssets";
import PortalClients from "@/pages/PortalClients";
import PortalSupport from "@/pages/PortalSupport";
import PortalDisclosures from "@/pages/PortalDisclosures";
import PortalDocuments from "@/pages/PortalDocuments";
import PortalPayPolicy from "@/pages/PortalPayPolicy";
import { guardControls } from "./guard";
import "@/index.css";

const other = "https://leadspply.com/guest.html";
function GuestRoutes() {
  return (
    <Routes>
      <Route
        element={
          <PortalOnboardingProvider>
            <Outlet />
          </PortalOnboardingProvider>
        }
      >
        <Route path="/portal" element={<PortalDashboard />} />
        <Route path="/portal/profile" element={<PortalProfile />} />
        <Route path="/portal/calendar" element={<PortalCalendar />} />
        <Route path="/portal/state-map" element={<PortalStateMap />} />
        <Route path="/portal/team" element={<PortalTeam />} />
      </Route>
      <Route path="/portal/carriers" element={<PortalCarrierSheet />} />
      <Route path="/portal/brand-assets" element={<PortalBrandAssets />} />
      <Route path="/portal/clients" element={<PortalClients />} />
      <Route path="/portal/support" element={<PortalSupport />} />
      <Route path="/portal/disclosures" element={<PortalDisclosures />} />
      <Route path="/portal/documents" element={<PortalDocuments />} />
      <Route path="/portal/pay-policy" element={<PortalPayPolicy />} />
      <Route
        path="/portal/leadspply/*"
        element={
          <PortalToolLayout title="LeadSpply">
            <a href={other}>Open the LeadSpply guest view</a>
          </PortalToolLayout>
        }
      />
      <Route path="*" element={<Navigate to="/portal" replace />} />
    </Routes>
  );
}

export function mount(
  user: User,
  read: (resource: string) => Promise<Response>,
  exit: () => void,
) {
  // Only a local view model. No employee JWT, refresh token or OAuth fallback.
  const session: Session = {
    user,
    access_token: "guest-view",
    refresh_token: "",
    expires_in: 1800,
    token_type: "guest",
  };
  const origin = new URL(getSupabaseConfig().url).origin;
  const native = window.fetch.bind(window);
  const pending = new Map<string, Promise<Response>>();
  window.fetch = async (input, init) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    if (
      url.origin === location.origin &&
      req.method === "GET" &&
      url.pathname.startsWith("/assets/")
    )
      return native(req);
    const denied = () =>
      Response.json({ message: "Read-only guest access" }, { status: 403 });
    if (url.origin !== origin) return denied();
    const match = /^\/(rest|functions)\/v1\/([a-z_-]+)$/.exec(url.pathname);
    if (!match) return denied();
    const [, kind, name] = match;
    if (
      req.method !== "GET" &&
      !(
        name === "portal-document-requests" &&
        req.method === "POST" &&
        (await req.json()).action === "list"
      )
    )
      return denied();
    const key = name + (kind === "functions" ? url.search : "");
    if (!pending.has(key))
      pending.set(
        key,
        read(key).finally(() => pending.delete(key)),
      );
    const res = (await pending.get(key)!).clone();
    if (
      res.ok &&
      kind === "rest" &&
      req.headers.get("accept")?.includes("pgrst.object")
    )
      return Response.json((await res.json())[0] ?? null);
    return res;
  };
  const client = getSupabaseClient();
  Object.assign(client.auth, {
    getUser: async () => ({ data: { user }, error: null }),
    getSession: async () => ({ data: { session }, error: null }),
    signOut: async () => exit(),
  });
  guardControls(other);
  createRoot(document.getElementById("root")!).render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <TooltipProvider>
        <GuestAuth session={session} exit={exit}>
          <HashRouter>
            <GuestRoutes />
          </HashRouter>
        </GuestAuth>
      </TooltipProvider>
    </QueryClientProvider>,
  );
}
