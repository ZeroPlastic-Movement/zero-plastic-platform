import type { ContributionType, PortalUser } from "./types";
import { isDistrictLevel } from "./access";

export const CONTRIBUTION_LABEL: Record<ContributionType, string> = {
  MONEY: "Money sponsorship",
  IN_KIND: "In-kind items",
  VENUE: "Venue",
  MEDIA: "Media",
  OTHER: "Other",
};

export function formatLkr(n: number | null): string {
  return n === null ? "" : `LKR ${n.toLocaleString("en-LK")}`;
}

/** President or above of a chapter (club admin, coordinator or advisor), or district level. */
export function isPresidentOrAbove(
  user: PortalUser,
  club: { id: string; districtId: string },
): boolean {
  return (
    isDistrictLevel(user, club.districtId) ||
    user.roles.some(
      (r) =>
        r.scope === "CLUB" &&
        r.scopeId === club.id &&
        (r.isClubAdmin || r.isCoordinator || r.isAdvisor),
    )
  );
}

/** Can register partners somewhere: a President or above of any chapter, or district level. */
export function canRegisterPartners(user: PortalUser): boolean {
  return (
    user.isSuperAdmin ||
    user.roles.some(
      (r) =>
        r.scope === "NATIONAL" ||
        r.scope === "DISTRICT" ||
        (r.scope === "CLUB" &&
          (r.isClubAdmin || r.isCoordinator || r.isAdvisor)),
    )
  );
}
