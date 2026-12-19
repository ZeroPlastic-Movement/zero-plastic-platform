import type { PortalUser } from "./types";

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
