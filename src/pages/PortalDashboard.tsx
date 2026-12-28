import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { Link } from "react-router-dom";
import {
  ArrowUpRight,
  Award,
  ClipboardList,
  FileSignature,
  GraduationCap,
  Link2,
  LogOut,
  Palette,
  Shield,
  TrendingUp,
  UserRound,
  Wrench,
} from "lucide-react";

/** 14px outline marks, one per tile, so a tile is identifiable at a glance. */
const ICON = { size: 18, strokeWidth: 1.75 } as const;

/** Picks a mark for a server-driven section by its id or title. */
function sectionIcon(id: string, title: string) {
  const key = `${id} ${title}`.toLowerCase();
  if (key.includes("script")) return <ClipboardList {...ICON} />;
  if (key.includes("track") || key.includes("sheet")) return <TrendingUp {...ICON} />;
  if (key.includes("brand")) return <Palette {...ICON} />;
  if (key.includes("incentive")) return <Award {...ICON} />;
  if (key.includes("train") || key.includes("resource")) return <GraduationCap {...ICON} />;
  if (key.includes("account")) return <UserRound {...ICON} />;
  if (key.includes("tool") || key.includes("sales")) return <Wrench {...ICON} />;
  return <Link2 {...ICON} />;
}
import PortalOnboardingAction from "@/components/portal/PortalOnboardingAction";
import { useRequiredPortalOnboarding } from "@/contexts/PortalOnboardingContext";
import { useAuth } from "@/contexts/AuthContext";
import { PORTAL_SECTIONS } from "@/lib/portal-links";
import { portalLeadSpplyHref } from "@/lib/portal-leadspply-sso";
import { portalPayHref, PORTAL_PAY_PATH } from "@/lib/portal-pay";
import { usePortalDashboardTabs } from "@/hooks/usePortalDashboardTabs";
import {
  isLinksDashboardSection,
  isDownloadsDashboardSection,
} from "@/lib/portal-dashboard-section-types";
import { withAccountSetupLink, type PortalDashboardSection } from "@/lib/portal-dashboard-tabs";
import PortalLeadSpplySnapshot from "@/components/PortalLeadSpplySnapshot";
import PortalReferralPanel from "@/components/PortalReferralPanel";
import { isOutbound, useSlowLoading } from "@/components/portal-tile-helpers";
import { hasAdminConsoleAccess, isAdminAssist, isGenesisAdmin } from "@/lib/roles";
import {
  shouldShowDirectDepositResignNotice,
  shouldShowIcaResignNotice,
  shouldShowW9ResignNotice,
} from "@/lib/portal-messages";
import PortalIncentivesList from "@/components/PortalIncentivesList";
import PortalBrandAssetsList from "@/components/PortalBrandAssetsList";
import PortalDashboardFilesList from "@/components/PortalDashboardFilesList";
import PortalPrimaryNav from "@/components/PortalPrimaryNav";
import PortalHeader from "@/components/portal/PortalHeader";
import BottomNav from "@/components/portal/BottomNav";
import PortalBentoStage from "@/components/PortalBentoStage";
import PortalNoticeBanner from "@/components/PortalNoticeBanner";
import PortalBentoMain from "@/components/portal/PortalBentoMain";
import PortalTile from "@/components/PortalBentoTile";
import { usePortalIncentives } from "@/hooks/usePortalIncentives";
import { usePortalBrandAssets } from "@/hooks/usePortalBrandAssets";
import { usePortalProfile } from "@/hooks/usePortalProfile";
import { getRecoveryEmailDashboardNotice } from "@/lib/portal-profile";
import { trackPageView } from "@/lib/analytics";
import { toast } from "sonner";
import "@/styles/home2.css";
import "@/styles/portal-bento.css";
import "@/styles/portal-tile.css";

const PORTAL_SOCIAL_LINKS = [
  {
    id: "facebook",
    label: "Facebook",
    href: "https://www.facebook.com/profile.php?id=61588062292202",
    iconSrc: "/fb.svg",
  },
  {
    id: "instagram",
    label: "Instagram",
    href: "https://www.instagram.com/thepncl_/",
    iconSrc: "/insta.svg",
  },
  {
    id: "linkedin",
    label: "LinkedIn",
    href: "https://www.linkedin.com/company/the-pncl/?viewAsMember=true",
    iconSrc: "/linkedin.svg",
  },
] as const;

const GRID_COLUMNS = 3;

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

/** "1 item", "7 items". */
function count(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? "" : "s"}`;
}

/** Tier 3 list for a section, with its existing empty and loading copy kept. */
function SectionReveal({
  section,
  incentives,
  incentivesLoading,
  brandAssets,
  brandAssetsLoading,
  brandAssetsSlow,
}: {
  section: PortalDashboardSection;
  incentives: ReturnType<typeof usePortalIncentives>["incentives"];
  incentivesLoading: boolean;
  brandAssets: ReturnType<typeof usePortalBrandAssets>["assets"];
  brandAssetsLoading: boolean;
  brandAssetsSlow: boolean;
}) {
  if (isLinksDashboardSection(section)) {
    if (section.links.length === 0) {
      return <p className="ptile-micro">No links published yet.</p>;
    }
    return (
      <ul className="ptile-reveal-list">
        {section.links.map((link) => {
          const href = portalLeadSpplyHref(portalPayHref(link.href));
          const outbound = isOutbound(href);
          return (
            <li key={link.id}>
              {link.external && href !== PORTAL_PAY_PATH ? (
                <a
                  className={`ptile-link${outbound ? " is-external" : ""}`}
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {link.title}
                  {outbound && <ArrowUpRight size={14} strokeWidth={1.75} aria-hidden="true" />}
                  <span className="ptile-sr">opens in a new tab</span>
                </a>
              ) : (
                <Link className="ptile-link" to={href}>
                  {link.title}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    );
  }

  if (isDownloadsDashboardSection(section)) {
    return section.files.length > 0 ? (
      <PortalDashboardFilesList items={section.files} />
    ) : (
      <p className="ptile-micro">No files published yet.</p>
    );
  }

  if (section.sectionType === "incentives") {
    if (incentivesLoading) return <p className="ptile-micro">Loading incentives...</p>;
    return incentives.length > 0 ? (
      <PortalIncentivesList items={incentives} />
    ) : (
      <p className="ptile-micro">No incentives published yet.</p>
    );
  }

  if (brandAssetsLoading) {
    return (
      <p className="ptile-micro">
        {brandAssetsSlow
          ? "Brand assets are taking longer than usual to load. Refresh the page if this continues."
          : "Loading brand assets..."}
      </p>
    );
  }

  return brandAssets.length > 0 ? (
    <>
      <PortalBrandAssetsList items={brandAssets} />
      <Link className="ptile-link" to="/portal/brand-assets">
        View all brand assets
      </Link>
    </>
  ) : (
    <p className="ptile-micro">No brand assets published yet.</p>
  );
}

export default function PortalDashboard() {
  const { signOut } = useAuth();
  const onboarding = useRequiredPortalOnboarding();
  const { todos: resolvedTodos, user: portalUser, ica: { submitted: icaSubmitted }, w9: { submitted: w9Submitted }, directDeposit: { submitted: directDepositSubmitted } } = onboarding;

  const [openSections, setOpenSections] = useState<Record<string, boolean>>({});
  /** Only one card's menu is open at a time. */
  const [openTile, setOpenTile] = useState<string | null>(null);

  const { incentives, loading: incentivesLoading } = usePortalIncentives();
  const { assets: brandAssets, loading: brandAssetsLoading } = usePortalBrandAssets();
  const { sections: dashboardSections } = usePortalDashboardTabs();
  const {
    profile,
    photoUrl,
    initials,
    displayName,
    loading: profileLoading,
  } = usePortalProfile(portalUser);
  // UI only: after 10 s of loading, the Brand assets reveal says so instead of
  // showing "Loading" forever. The hook is untouched; nothing falls back silently.
  const brandAssetsSlow = useSlowLoading(brandAssetsLoading);

  const showIcaResignNotice = resolvedTodos.some(todo => todo.id === "ica_setup") && shouldShowIcaResignNotice(portalUser) && !icaSubmitted;
  const showW9ResignNotice = resolvedTodos.some(todo => todo.id === "w9_setup") && shouldShowW9ResignNotice(portalUser) && !w9Submitted;
  const showDirectDepositResignNotice =
    resolvedTodos.some(todo => todo.id === "direct_deposit_setup") && shouldShowDirectDepositResignNotice(portalUser) && !directDepositSubmitted;
  const recoveryEmailNotice = getRecoveryEmailDashboardNotice(profile, profileLoading);
  const recoveryEmailNoticeContent = recoveryEmailNotice === "missing"
    ? {
      title: "Add your personal recovery email",
      description:
        "Add a personal email so you can recover your PNCL Google account and receive your electronic 1099.",
      action: "Add recovery email",
    }
    : recoveryEmailNotice === "error"
      ? {
        title: "Recovery email needs attention",
        description:
          "Your personal recovery email is saved, but Google Workspace could not be updated. Open your profile to retry the sync.",
        action: "Retry in profile",
      }
      : recoveryEmailNotice === "pending"
        ? {
          title: "Finish syncing your recovery email",
          description:
            "Your personal recovery email is saved, but Google Workspace has not confirmed it yet. Open your profile and save your information to finish the sync.",
          action: "Review and sync",
        }
        : null;

  const displaySections = useMemo((): PortalDashboardSection[] => {
    if (dashboardSections.length > 0) {
      return withAccountSetupLink(dashboardSections).filter((section) =>
        isLinksDashboardSection(section)
          ? section.links.length > 0
          : isDownloadsDashboardSection(section)
            ? section.files.length > 0
            : true,
      );
    }

    return withAccountSetupLink([
      ...PORTAL_SECTIONS.map((section) => ({
        id: section.id,
        title: section.title,
        sectionType: "links" as const,
        links: section.links.map((link) => ({
          id: link.id,
          title: link.title,
          description: link.description,
          href: link.href,
          external: link.external,
        })),
        files: [],
      })),
      {
        id: "incentives",
        title: "Incentives",
        sectionType: "incentives" as const,
        links: [],
        files: [],
      },
      {
        id: "brand-assets",
        title: "Brand assets",
        sectionType: "brand_assets" as const,
        links: [],
        files: [],
      },
    ]);
  }, [dashboardSections]);

  useEffect(() => {
    document.title = "Employee Portal — PNCL";
    trackPageView("portal_dashboard");
    window.scrollTo(0, 0);
  }, []);

  const toggleSection = useCallback((id: string) => {
    setOpenSections((prev) => ({ ...prev, [id]: !prev[id] }));
  }, []);

  /** Opening one card's menu closes whichever was open. */
  const handleOpen = useCallback(
    (id: string) => (next: boolean) => {
      setOpenTile(next ? id : null);
      toggleSection(id);
    },
    [toggleSection],
  );

  const handleSignOut = async () => {
    try {
      await signOut();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unable to sign out";
      toast.error(message);
    }
  };

  const agentEmail = portalUser?.email ?? "";
  const showAdminLink = hasAdminConsoleAccess(portalUser);
  const adminLink = isGenesisAdmin(portalUser)
    ? "/portal/admin/genesis"
    : isAdminAssist(portalUser)
      ? "/portal/admin/hierarchy"
      : "/portal/admin";
  const adminLinkLabel = isGenesisAdmin(portalUser)
    ? "Genesis admin"
    : isAdminAssist(portalUser)
      ? "Admin assist"
      : "Admin console";

  const resignNotices = [
    showIcaResignNotice && {
      title: "Re-sign your Independent Contractor Agreement",
      body: "PNCL has requested a new signature on your Independent Contractor Agreement.",
      href: "/portal/ica",
      cta: "Re-sign agreement",
    },
    showW9ResignNotice && {
      title: "Fill out a new W-9",
      body: "Your previous W-9 was removed and needs to be completed again.",
      href: "/portal/w9",
      cta: "Complete W-9",
    },
    showDirectDepositResignNotice && {
      title: "Fill out a new direct deposit form",
      body: "Your previous direct deposit form was removed and needs completing again.",
      href: "/portal/direct-deposit",
      cta: "Complete direct deposit form",
    },
  ].filter(Boolean) as Array<{ title: string; body: string; href: string; cta: string }>;

  const tiles: ReactNode[] = [];
  const slot = () => {
    const position = tiles.length;
    return {
      index: position + 1,
      row: Math.floor(position / GRID_COLUMNS),
      order: position,
    };
  };
  const menuProps = (id: string) => ({
    open: openTile === id,
    onOpenChange: handleOpen(id),
  });

  const indexTile = (id: string, title: string, itemCount: number, reveal: ReactNode) => {
    const spot = slot();
    return (
      <PortalTile
        key={id}
        index={spot.index}
        row={spot.row}
        order={spot.order}
        title={title}
        icon={sectionIcon(id, title)}
        headerCount={pad(itemCount)}
        ariaLabel={`${title}, ${count(itemCount, "item")}`}
        {...menuProps(id)}
        meta={count(itemCount, "item")}
        reveal={<div className="ptile-reveal-body">{reveal}</div>}
      />
    );
  };

  // 01 Referral links. No count; the panel owns the copy and the team dashboard link.
  if (!portalUser?.app_metadata?.guest) {
    const spot = slot();
    tiles.push(
      <PortalTile
        key="referrals"
        index={spot.index}
        row={spot.row}
        order={spot.order}
        title="Referral links"
        icon={<Link2 {...ICON} />}
        {...menuProps("referrals")}
        reveal={
          <div className="ptile-reveal-body">
            <PortalReferralPanel embedded />
            <Link className="ptile-link" to="/portal/team">
              Open team dashboard
            </Link>
          </div>
        }
      />,
    );
  }

  // 02 onward: one card per dashboard section, in the order the server sends them.
  displaySections.forEach((section) => {
    const itemCount = isLinksDashboardSection(section)
      ? section.links.length
      : isDownloadsDashboardSection(section)
        ? section.files.length
        : section.sectionType === "incentives"
          ? incentives.length
          : brandAssets.length;
    tiles.push(
      indexTile(
        section.id,
        section.title,
        itemCount,
        <SectionReveal
          section={section}
          incentives={incentives}
          incentivesLoading={incentivesLoading}
          brandAssets={brandAssets}
          brandAssetsLoading={brandAssetsLoading}
          brandAssetsSlow={brandAssetsSlow}
        />,
      ),
    );
  });

  return (
    <div className="home2-page">
      <PortalBentoMain>
        <PortalHeader
          name={displayName}
          email={agentEmail}
          initials={initials}
          photoUrl={photoUrl}
          action={<PortalOnboardingAction />}
        />

        <PortalPrimaryNav />

        <div className="portal-dashboard-sections">
          {resolvedTodos.some(todo => todo.id.startsWith("document_request_") && todo.notifyOnLogin && !todo.completed) && (
            <PortalNoticeBanner role="status" icon={<FileSignature size={20} />}
              title="Documents need your signature"
              body="PNCL has sent you documents to review and sign. Your signed copies will stay in your portal."
              href="/portal/documents" cta="Review documents" />
          )}
          {resignNotices.map((notice) => (
            <PortalNoticeBanner
              key={notice.href}
              role="alert"
              icon={<FileSignature size={20} strokeWidth={2.25} />}
              title={notice.title}
              body={notice.body}
              href={notice.href}
              cta={notice.cta}
            />
          ))}

          {!portalUser?.app_metadata?.guest && recoveryEmailNoticeContent && (
            <PortalNoticeBanner
              role={recoveryEmailNotice === "error" ? "alert" : "status"}
              icon={<Shield size={20} strokeWidth={2.25} />}
              title={recoveryEmailNoticeContent.title}
              body={recoveryEmailNoticeContent.description}
              href="/portal/profile?tab=details"
              cta={recoveryEmailNoticeContent.action}
              dismissKey={`portal-notice-dismissed:recovery-${recoveryEmailNotice}`}
            />
          )}

          <PortalLeadSpplySnapshot userId={portalUser?.id} />

          <PortalBentoStage>
            <div className="portal-bento-grid">{tiles}</div>
          </PortalBentoStage>
        </div>

        <div className="portal-bento-footer">
          {showAdminLink && (
            <Link to={adminLink} className="portal-bento-footer-link">
              <Shield size={15} strokeWidth={2} aria-hidden="true" />
              <span>{adminLinkLabel}</span>
            </Link>
          )}

          <button
            type="button"
            className="portal-bento-footer-link"
            onClick={handleSignOut}
          >
            <LogOut size={15} strokeWidth={2} aria-hidden="true" />
            Sign out
          </button>

          <div className="portal-bento-socials">
            {PORTAL_SOCIAL_LINKS.map((link) => (
              <a
                key={link.id}
                href={link.href}
                target="_blank"
                rel="noopener noreferrer"
                className="portal-bento-social"
                aria-label={link.label}
              >
                <span
                  style={{
                    WebkitMaskImage: `url(${link.iconSrc})`,
                    maskImage: `url(${link.iconSrc})`,
                  }}
                  aria-hidden="true"
                />
              </a>
            ))}
          </div>
        </div>
      </PortalBentoMain>

      {/* Outside <main> so the fixed navigation keeps its viewport anchor. */}
      <BottomNav />
    </div>
  );
}
