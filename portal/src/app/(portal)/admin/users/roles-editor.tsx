"use client";

import { PlusIcon, Trash2Icon } from "lucide-react";
import { ClubOptions } from "@/components/club-options";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { ClubSummary, District, PortalRoleScope } from "@/lib/types";

export interface RoleDraft {
  key: string;
  scope: PortalRoleScope;
  scopeId: string;
  title: string;
  isClubAdmin: boolean;
  isCoordinator: boolean;
  isAdvisor: boolean;
}

export const SCOPE_LABEL: Record<PortalRoleScope, string> = {
  NATIONAL: "National",
  DISTRICT: "District",
  CLUB: "Club",
  PROJECT: "National project",
  SOCIAL_MEDIA: "Publishing",
};

/** What a person does, in the words people use. Each one sets the level and access behind it. */
export type RoleKind =
  | "COORDINATOR"
  | "ADVISOR"
  | "DISTRICT_DIRECTOR"
  | "PRESIDENT"
  | "CO_LEADER"
  | "NATIONAL"
  | "PROJECT_HEAD"
  | "SOCIAL_MEDIA_MANAGER";

export const KIND_LABEL: Record<RoleKind, string> = {
  COORDINATOR: "Coordinator",
  ADVISOR: "Advisor",
  DISTRICT_DIRECTOR: "District Director",
  PRESIDENT: "President",
  CO_LEADER: "Co-leader",
  NATIONAL: "National team",
  PROJECT_HEAD: "Project head",
  SOCIAL_MEDIA_MANAGER: "Social Media Manager",
};

const KIND_HINT: Record<RoleKind, string> = {
  COORDINATOR:
    "Ranks above the President and approves the club's push messages.",
  ADVISOR:
    "From the university. Same access as the Coordinator, for this club only.",
  DISTRICT_DIRECTOR: "Looks after every club in the district.",
  PRESIDENT: "Leads the club and manages its projects and Volunteers.",
  CO_LEADER: "Helps the President run the club.",
  NATIONAL: "Sees and manages every district and club.",
  PROJECT_HEAD: "Runs this one national project only.",
  SOCIAL_MEDIA_MANAGER:
    "Publishes finished projects to social media and the websites. Sees only the Publish page.",
};

const KIND_SCOPE: Record<RoleKind, PortalRoleScope> = {
  COORDINATOR: "CLUB",
  ADVISOR: "CLUB",
  DISTRICT_DIRECTOR: "DISTRICT",
  PRESIDENT: "CLUB",
  CO_LEADER: "CLUB",
  NATIONAL: "NATIONAL",
  PROJECT_HEAD: "PROJECT",
  SOCIAL_MEDIA_MANAGER: "SOCIAL_MEDIA",
};

type RoleFlags = {
  scope: PortalRoleScope;
  isClubAdmin: boolean;
  isCoordinator: boolean;
  isAdvisor?: boolean;
};

/** A club role can be two things at once, such as President and Coordinator. */
export function kindsOf(r: RoleFlags): RoleKind[] {
  if (r.scope === "DISTRICT") return ["DISTRICT_DIRECTOR"];
  if (r.scope === "NATIONAL") return ["NATIONAL"];
  if (r.scope === "SOCIAL_MEDIA") return ["SOCIAL_MEDIA_MANAGER"];
  if (r.scope === "PROJECT") return ["PROJECT_HEAD"];
  const kinds: RoleKind[] = [];
  if (r.isClubAdmin) kinds.push("PRESIDENT");
  if (r.isCoordinator) kinds.push("COORDINATOR");
  if (r.isAdvisor) kinds.push("ADVISOR");
  return kinds.length ? kinds : ["CO_LEADER"];
}

function patchFor(kind: RoleKind, from: RoleDraft): Partial<RoleDraft> {
  const scope = KIND_SCOPE[kind];
  return {
    scope,
    scopeId: scope === from.scope ? from.scopeId : "",
    title: KIND_LABEL[kind],
    isClubAdmin: kind === "PRESIDENT",
    isCoordinator: kind === "COORDINATOR",
    isAdvisor: kind === "ADVISOR",
  };
}

export function newRoleDraft(): RoleDraft {
  return {
    key: crypto.randomUUID(),
    scope: "CLUB",
    scopeId: "",
    title: KIND_LABEL.COORDINATOR,
    isClubAdmin: false,
    isCoordinator: true,
    isAdvisor: false,
  };
}

/** Returns an error message per role key, for roles that can't be saved yet. */
export function roleErrors(roles: RoleDraft[]): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const r of roles) {
    if (r.scope === "DISTRICT" && !r.scopeId)
      errors[r.key] = "Choose a district";
    if (r.scope === "CLUB" && !r.scopeId) errors[r.key] = "Choose a club";
    if (r.scope === "PROJECT" && !r.scopeId)
      errors[r.key] = "Choose a national project";
  }
  return errors;
}

interface Props {
  roles: RoleDraft[];
  onChange: (roles: RoleDraft[]) => void;
  districts: District[];
  clubs: ClubSummary[];
  /** National projects, for project head logins. */
  nationalProjects?: Array<{ id: string; title: string | null }>;
  showErrors: boolean;
}

export function RolesEditor({
  roles,
  onChange,
  districts,
  clubs,
  nationalProjects = [],
  showErrors,
}: Props) {
  const errors = roleErrors(roles);
  const update = (key: string, patch: Partial<RoleDraft>) =>
    onChange(roles.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  function pickKind(role: RoleDraft, kind: RoleKind) {
    const patch = patchFor(kind, role);
    // Only university clubs have an advisor.
    const district = clubs.some(
      (c) => c.id === patch.scopeId && c.type === "DISTRICT",
    );
    update(
      role.key,
      kind === "ADVISOR" && district ? { ...patch, scopeId: "" } : patch,
    );
  }

  return (
    <div className="space-y-3">
      {roles.length === 0 ? (
        <p className="rounded-md border border-dashed p-4 text-body-md text-muted-foreground">
          No roles yet. Without a role, this person can sign in but can&apos;t
          see any district or club.
        </p>
      ) : null}

      {roles.map((role, index) => {
        const kinds = kindsOf(role);
        return (
          <fieldset
            key={role.key}
            className="min-w-0 space-y-3 rounded-md border bg-muted p-4"
          >
            <legend className="sr-only">Role {index + 1}</legend>
            <div className="grid grid-cols-[190px_minmax(0,1fr)_auto] items-end gap-3">
              <div className="space-y-2">
                <Label htmlFor={`kind-${role.key}`}>Role</Label>
                <Select
                  value={kinds.join("+")}
                  onValueChange={(v) => {
                    // Choosing the double role it already has changes nothing.
                    if (v in KIND_LABEL) pickKind(role, v as RoleKind);
                  }}
                >
                  <SelectTrigger id={`kind-${role.key}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {kinds.length > 1 ? (
                      <SelectItem value={kinds.join("+")}>
                        {kinds.map((k) => KIND_LABEL[k]).join(" and ")}
                      </SelectItem>
                    ) : null}
                    {(Object.keys(KIND_LABEL) as RoleKind[]).map((k) => (
                      <SelectItem key={k} value={k}>
                        {KIND_LABEL[k]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                {role.scope === "NATIONAL" || role.scope === "SOCIAL_MEDIA" ? (
                  <>
                    <Label>Applies to</Label>
                    <p className="flex h-12 items-center text-body-md text-muted-foreground">
                      {role.scope === "NATIONAL"
                        ? "All districts and clubs"
                        : "Finished projects of all clubs"}
                    </p>
                  </>
                ) : (
                  <>
                    <Label htmlFor={`target-${role.key}`}>
                      {role.scope === "DISTRICT"
                        ? "District"
                        : role.scope === "PROJECT"
                          ? "Project"
                          : "Club"}
                    </Label>
                    <Select
                      value={role.scopeId}
                      onValueChange={(scopeId) => update(role.key, { scopeId })}
                    >
                      <SelectTrigger
                        id={`target-${role.key}`}
                        className="w-full min-w-0"
                        aria-invalid={showErrors && Boolean(errors[role.key])}
                      >
                        <SelectValue
                          placeholder={
                            role.scope === "DISTRICT"
                              ? "Choose a district"
                              : role.scope === "PROJECT"
                                ? "Choose a national project"
                                : "Choose a club"
                          }
                        />
                      </SelectTrigger>
                      <SelectContent>
                        {role.scope === "PROJECT" ? (
                          nationalProjects.map((p) => (
                            <SelectItem key={p.id} value={p.id}>
                              {p.title ?? "Untitled project"}
                            </SelectItem>
                          ))
                        ) : role.scope === "DISTRICT" ? (
                          districts.map((d) => (
                            <SelectItem key={d.id} value={d.id}>
                              {d.name}
                            </SelectItem>
                          ))
                        ) : (
                          <ClubOptions
                            clubs={
                              role.isAdvisor
                                ? clubs.filter((c) => c.type === "UNIVERSITY")
                                : clubs
                            }
                            label={(c) => `${c.name} · ${c.district.name}`}
                          />
                        )}
                      </SelectContent>
                    </Select>
                  </>
                )}
              </div>

              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() =>
                  onChange(roles.filter((r) => r.key !== role.key))
                }
                aria-label={`Remove role ${index + 1}`}
              >
                <Trash2Icon />
              </Button>
            </div>

            {showErrors && errors[role.key] ? (
              <p className="text-body-sm text-error">{errors[role.key]}</p>
            ) : null}
            {role.scope === "DISTRICT" && districts.length === 0 ? (
              <p className="text-body-sm text-muted-foreground">
                No districts yet. Create districts first.
              </p>
            ) : null}
            {role.scope === "PROJECT" && nationalProjects.length === 0 ? (
              <p className="text-body-sm text-muted-foreground">
                No national projects yet. Create one from Projects first.
              </p>
            ) : null}
            {role.scope === "CLUB" && clubs.length === 0 ? (
              <p className="text-body-sm text-muted-foreground">
                No clubs yet. Create clubs first.
              </p>
            ) : null}

            <p className="text-body-sm text-muted-foreground">
              {kinds.map((k) => KIND_HINT[k]).join(" ")}
            </p>
            <div className="space-y-2">
              <Label htmlFor={`title-${role.key}`}>
                Title shown next to their name (Optional)
              </Label>
              <Input
                id={`title-${role.key}`}
                value={role.title}
                maxLength={80}
                onChange={(e) => update(role.key, { title: e.target.value })}
              />
            </div>
          </fieldset>
        );
      })}

      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => onChange([...roles, newRoleDraft()])}
      >
        <PlusIcon />
        Add role
      </Button>
    </div>
  );
}
