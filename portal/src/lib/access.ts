import type { PortalProject, PortalUser } from "./types";

/** National team or super admin: sees every district and chapter. */
export function isNational(user: PortalUser): boolean {
  return user.isSuperAdmin || user.roles.some((r) => r.scope === "NATIONAL");
}

/** District ids where the user is on the District team (District Director access). */
export function districtIds(user: PortalUser): string[] {
  return user.roles
    .filter((r) => r.scope === "DISTRICT" && r.scopeId)
    .map((r) => r.scopeId!);
}

/** Can create and manage chapters: national team or a District Director. */
export function canManageChapters(user: PortalUser): boolean {
  return isNational(user) || districtIds(user).length > 0;
}

/** District-level access to one chapter's district (deactivate, delete, change type). */
export function isDistrictLevel(user: PortalUser, districtId: string): boolean {
  return isNational(user) || districtIds(user).includes(districtId);
}

/** Chapter ids the user leads, plus the chapters their district club runs. */
export function clubIds(user: PortalUser): string[] {
  const own = user.roles
    .filter((r) => r.scope === "CLUB" && r.scopeId)
    .map((r) => r.scopeId!);
  return [...new Set([...own, ...(user.managedClubIds ?? [])])];
}

/** Can see a chapter's Volunteers: chapter leaders, District Directors and national. */
export function canSeeVolunteers(user: PortalUser): boolean {
  return canManageChapters(user) || clubIds(user).length > 0;
}

/** Can look up old app records: Coordinators, Advisors, District Directors and national. */
export function canSeeOldApp(user: PortalUser): boolean {
  return (
    canManageChapters(user) ||
    user.roles.some(
      (r) => r.scope === "CLUB" && (r.isCoordinator || r.isAdvisor),
    )
  );
}

/** Chapter leaders create and send projects (the super admin can too, for support). */
export function canCreateProjects(user: PortalUser): boolean {
  return user.isSuperAdmin || clubIds(user).length > 0;
}

/** District Director (or national) for this district: reviews its projects. */
export function isReviewer(user: PortalUser, districtId: string): boolean {
  return isDistrictLevel(user, districtId);
}

/** National projects this user heads (project head login). */
export function projectIds(user: PortalUser): string[] {
  return user.roles
    .filter((r) => r.scope === "PROJECT" && r.scopeId)
    .map((r) => r.scopeId!);
}

/** Only heads one national project: no chapter or district pages. */
export function isProjectHeadOnly(user: PortalUser): boolean {
  return (
    !user.isSuperAdmin &&
    projectIds(user).length > 0 &&
    user.roles.every((r) => r.scope === "PROJECT")
  );
}

/** Publishes finished projects to social media and the websites. */
export function canPublish(user: PortalUser): boolean {
  return (
    user.isSuperAdmin || user.roles.some((r) => r.scope === "SOCIAL_MEDIA")
  );
}

/** Social Media Manager and nothing else: sees only the Publish page and its alerts. */
export function isPublisherOnly(user: PortalUser): boolean {
  return (
    !user.isSuperAdmin &&
    user.roles.length > 0 &&
    user.roles.every((r) => r.scope === "SOCIAL_MEDIA")
  );
}

/** The first page after signing in. */
export function homeFor(user: PortalUser): string {
  return isPublisherOnly(user) ? "/publish/" : "/dashboard/";
}

type ProjectLike = Pick<
  PortalProject,
  "id" | "club" | "district" | "isNational" | "districts"
>;

/** Districts whose Directors look after the project. */
export function projectDistrictIds(p: ProjectLike): string[] {
  if (p.isNational) return (p.districts ?? []).map((d) => d.id);
  return p.district ? [p.district.id] : [];
}

/** Runs the project: chapter leaders, a national project's heads, the national team. */
export function isProjectLeader(user: PortalUser, p: ProjectLike): boolean {
  if (user.isSuperAdmin) return true;
  if (p.isNational) return isNational(user) || projectIds(user).includes(p.id);
  return !!p.club && clubIds(user).includes(p.club.id);
}

/**
 * Approves this project and its report: the District Director, or for a national
 * project only the national team.
 */
export function isProjectReviewer(user: PortalUser, p: ProjectLike): boolean {
  return isNational(user) || (!p.isNational && isProjectOverseer(user, p));
}

/** Looks after this project: also a national project's assigned District Directors. */
export function isProjectOverseer(user: PortalUser, p: ProjectLike): boolean {
  return (
    isNational(user) ||
    projectDistrictIds(p).some((d) => districtIds(user).includes(d))
  );
}

/** Organiser of national projects. A name only: not a chapter. */
export const NATIONAL_ORGANISER = "ZeroPlastic National Movement";

/** Who organises the project: "Colombo North" or "ZeroPlastic National Movement". */
export function hostName(p: { club?: { name: string } | null }): string {
  return p.club?.name ?? NATIONAL_ORGANISER;
}

/** Who approves the project and its report. */
export function approverName(p: { isNational?: boolean }): string {
  return p.isNational ? "national team" : "District Director";
}
