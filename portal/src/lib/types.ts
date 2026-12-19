export type PortalRoleScope = "NATIONAL" | "DISTRICT" | "CLUB";

export interface PortalRole {
  id: string;
  scope: PortalRoleScope;
  scopeId: string | null;
  title: string | null;
  isClubAdmin: boolean;
}

export interface PortalUser {
  id: string;
  email: string;
  name: string;
  phone: string | null;
  status: "ACTIVE" | "DISABLED";
  isSuperAdmin: boolean;
  hasPassword: boolean;
  lastLoginAt: string | null;
  roles: PortalRole[];
}

export interface PortalTokens {
  accessToken: string;
  refreshToken: string;
}

export interface District {
  id: string;
  name: string;
}

export interface ClubSummary {
  id: string;
  name: string;
  type: "DISTRICT" | "UNIVERSITY";
  status: "ACTIVE" | "DEACTIVATED";
  district: { id: string; name: string };
}

export interface RoleInput {
  scope: PortalRoleScope;
  scopeId?: string | null;
  title?: string | null;
  isClubAdmin?: boolean;
}
