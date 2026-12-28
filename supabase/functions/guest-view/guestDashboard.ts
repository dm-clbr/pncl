import type {
  SupabaseClient,
  User,
} from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { loadDashboardTabs } from "../_shared/portalDashboardTabs.ts";

export async function guestDashboard(adminClient: SupabaseClient, user: User) {
  const sections = await loadDashboardTabs(adminClient, true);
  return ({
    sections: sections
      .filter((section) => {
        if (section.sectionType === "links") return section.links.length > 0;
        if (section.sectionType === "downloads") {
          return section.files.length > 0;
        }
        return section.published;
      })
      .map((section) => ({
        id: section.id,
        title: section.title,
        sectionType: section.sectionType,
        sortOrder: section.sortOrder,
        links: section.sectionType === "links"
          ? section.links
            .filter((link) => link.published)
            .map((link) => ({
              id: link.id,
              title: link.title,
              description: link.description,
              href: link.href,
              external: link.external,
              icon: link.icon,
            }))
          : [],
        files: section.sectionType === "downloads"
          ? section.files
            .filter((file) => file.published)
            .map((file) => ({
              id: file.id,
              title: file.title,
              description: file.description,
              url: file.url,
              fileName: file.fileName,
              contentType: file.contentType,
            }))
          : [],
      })),
  });
}
