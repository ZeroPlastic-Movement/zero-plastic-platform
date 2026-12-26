"use client";

import { PlusIcon, Trash2Icon } from "lucide-react";
import { ClubOptions } from "@/components/club-options";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
  CLUB: "Chapter",
  PROJECT: "National project",
};

const TITLE_HINT: Record<PortalRoleScope, string> = {
  NATIONAL: "e.g. National coordinator",
  DISTRICT: "e.g. District Director",
  CLUB: "e.g. President",
  PROJECT: "e.g. Project head",
};

export function newRoleDraft(): RoleDraft {
  return {
    key: crypto.randomUUID(),
    scope: "CLUB",
    scopeId: "",
    title: "",
    isClubAdmin: false,
    isCoordinator: false,
    isAdvisor: false,
  };
}

/** Returns an error message per role key, for roles that can't be saved yet. */
export function roleErrors(roles: RoleDraft[]): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const r of roles) {
    if (r.scope === "DISTRICT" && !r.scopeId)
      errors[r.key] = "Choose a district";
    if (r.scope === "CLUB" && !r.scopeId) errors[r.key] = "Choose a chapter";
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

  return (
    <div className="space-y-3">
      {roles.length === 0 ? (
        <p className="rounded-md border border-dashed p-4 text-body-md text-muted-foreground">
          No roles yet. Without a role, this person can sign in but can&apos;t
          see any district or chapter.
        </p>
      ) : null}

      {roles.map((role, index) => (
        <fieldset
          key={role.key}
          className="space-y-3 rounded-md border bg-muted p-4"
        >
          <legend className="sr-only">Role {index + 1}</legend>
          <div className="grid grid-cols-[140px_1fr_auto] items-end gap-3">
            <div className="space-y-2">
              <Label htmlFor={`scope-${role.key}`}>Level</Label>
              <Select
                value={role.scope}
                onValueChange={(scope: PortalRoleScope) =>
                  update(role.key, {
                    scope,
                    scopeId: "",
                    isClubAdmin: false,
                    isCoordinator: false,
                    isAdvisor: false,
                  })
                }
              >
                <SelectTrigger id={`scope-${role.key}`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(SCOPE_LABEL) as PortalRoleScope[]).map((s) => (
                    <SelectItem key={s} value={s}>
                      {SCOPE_LABEL[s]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              {role.scope === "NATIONAL" ? (
                <>
                  <Label>Applies to</Label>
                  <p className="flex h-12 items-center text-body-md text-muted-foreground">
                    All districts and chapters
                  </p>
                </>
              ) : (
                <>
                  <Label htmlFor={`target-${role.key}`}>
                    {role.scope === "DISTRICT"
                      ? "District"
                      : role.scope === "PROJECT"
                        ? "Project"
                        : "Chapter"}
                  </Label>
                  <Select
                    value={role.scopeId}
                    onValueChange={(scopeId) =>
                      update(role.key, {
                        scopeId,
                        // Only university clubs have an advisor.
                        ...(clubs.some(
                          (c) => c.id === scopeId && c.type === "DISTRICT",
                        )
                          ? { isAdvisor: false }
                          : {}),
                      })
                    }
                  >
                    <SelectTrigger
                      id={`target-${role.key}`}
                      aria-invalid={showErrors && Boolean(errors[role.key])}
                    >
                      <SelectValue
                        placeholder={
                          role.scope === "DISTRICT"
                            ? "Choose a district"
                            : role.scope === "PROJECT"
                              ? "Choose a national project"
                              : "Choose a chapter"
                        }
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {role.scope === "PROJECT"
                        ? nationalProjects.map((p) => (
                            <SelectItem key={p.id} value={p.id}>
                              {p.title ?? "Untitled project"}
                            </SelectItem>
                          ))
                        : role.scope === "DISTRICT"
                          ? districts.map((d) => (
                              <SelectItem key={d.id} value={d.id}>
                                {d.name}
                              </SelectItem>
                            ))
                          : (
                              <ClubOptions
                                clubs={clubs}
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
              onClick={() => onChange(roles.filter((r) => r.key !== role.key))}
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
          {role.scope === "PROJECT" ? (
            <p className="text-body-sm text-muted-foreground">
              {nationalProjects.length
                ? "Project head: signs in to run this one national project only."
                : "No national projects yet. Create one from Projects first."}
            </p>
          ) : null}
          {role.scope === "CLUB" && clubs.length === 0 ? (
            <p className="text-body-sm text-muted-foreground">
              No chapters yet. Create chapters first.
            </p>
          ) : null}

          <div className="grid grid-cols-[1fr_auto_auto_auto] items-center gap-3">
            <div className="space-y-2">
              <Label htmlFor={`title-${role.key}`}>Position (Optional)</Label>
              <Input
                id={`title-${role.key}`}
                value={role.title}
                maxLength={80}
                onChange={(e) => update(role.key, { title: e.target.value })}
                placeholder={TITLE_HINT[role.scope]}
              />
            </div>
            {role.scope === "CLUB" ? (
              <label className="mt-7 flex items-center gap-2 text-body-md">
                <Checkbox
                  checked={role.isClubAdmin}
                  onCheckedChange={(v) =>
                    update(role.key, { isClubAdmin: v === true })
                  }
                />
                Club admin
              </label>
            ) : null}
            {role.scope === "CLUB" ? (
              <label
                className="mt-7 flex items-center gap-2 text-body-md"
                title="Ranks above the President and approves the chapter's push messages"
              >
                <Checkbox
                  checked={role.isCoordinator}
                  onCheckedChange={(v) =>
                    update(role.key, { isCoordinator: v === true })
                  }
                />
                Coordinator
              </label>
            ) : null}
            {role.scope === "CLUB" &&
            clubs.some(
              (c) => c.id === role.scopeId && c.type === "UNIVERSITY",
            ) ? (
              <label
                className="mt-7 flex items-center gap-2 text-body-md"
                title="From the university. Same access as the Coordinator, for this club only"
              >
                <Checkbox
                  checked={role.isAdvisor}
                  onCheckedChange={(v) =>
                    update(role.key, { isAdvisor: v === true })
                  }
                />
                Advisor
              </label>
            ) : null}
          </div>
        </fieldset>
      ))}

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
