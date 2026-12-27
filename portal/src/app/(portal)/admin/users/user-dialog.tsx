"use client";

import { useState } from "react";
import { toast } from "sonner";
import { FormError } from "@/components/form-error";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { api, errorMessage } from "@/lib/api";
import type { ClubSummary, District, PortalUser, RoleInput } from "@/lib/types";
import {
  newRoleDraft,
  roleErrors,
  RolesEditor,
  type RoleDraft,
} from "./roles-editor";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function toDrafts(user: PortalUser | null): RoleDraft[] {
  return (user?.roles ?? []).map((r) => ({
    key: r.id,
    scope: r.scope,
    scopeId: r.scopeId ?? "",
    title: r.title ?? "",
    isClubAdmin: r.isClubAdmin,
    isCoordinator: r.isCoordinator,
    isAdvisor: r.isAdvisor ?? false,
  }));
}

function toInput(roles: RoleDraft[]): RoleInput[] {
  return roles.map((r) => ({
    scope: r.scope,
    scopeId:
      r.scope === "NATIONAL" || r.scope === "SOCIAL_MEDIA" ? null : r.scopeId,
    title: r.title.trim() || null,
    isClubAdmin: r.scope === "CLUB" ? r.isClubAdmin : false,
    isCoordinator: r.scope === "CLUB" ? r.isCoordinator : false,
    isAdvisor: r.scope === "CLUB" ? r.isAdvisor : false,
  }));
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The account to edit, or null to create a new one. */
  user: PortalUser | null;
  currentUserId: string;
  districts: District[];
  clubs: ClubSummary[];
  nationalProjects?: Array<{ id: string; title: string | null }>;
  onSaved: (user: PortalUser) => void;
  /** Roles to start a new account with, e.g. a chapter's leader role. */
  initialRoles?: RoleDraft[];
}

export function UserDialog(props: Props) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[640px]">
        {/* The form mounts each time the dialog opens, so it always starts from the account's saved values. */}
        <UserForm {...props} />
      </DialogContent>
    </Dialog>
  );
}

function UserForm({
  onOpenChange,
  user,
  currentUserId,
  districts,
  clubs,
  nationalProjects,
  onSaved,
  initialRoles,
}: Props) {
  const editing = user !== null;
  const [name, setName] = useState(user?.name ?? "");
  const [email, setEmail] = useState(user?.email ?? "");
  const [phone, setPhone] = useState(user?.phone ?? "");
  const [isSuperAdmin, setIsSuperAdmin] = useState(user?.isSuperAdmin ?? false);
  const [roles, setRoles] = useState<RoleDraft[]>(() =>
    user ? toDrafts(user) : (initialRoles ?? [newRoleDraft()]),
  );
  const [showErrors, setShowErrors] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const nameError = name.trim().length < 2 ? "Enter a name" : null;
  const emailError =
    !editing && !EMAIL_RE.test(email.trim()) ? "Enter a valid email" : null;
  const rolesInvalid = Object.keys(roleErrors(roles)).length > 0;
  const isSelf = user?.id === currentUserId;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setShowErrors(true);
    if (nameError || emailError || rolesInvalid) return;
    setError(null);
    setSaving(true);
    try {
      let saved: PortalUser;
      if (editing) {
        saved = await api<PortalUser>(`/portal/admin/users/${user.id}`, {
          method: "PATCH",
          body: {
            name: name.trim(),
            phone: phone.trim(),
            ...(isSelf ? {} : { isSuperAdmin }),
          },
        });
        // Show the saved details at once, even if saving the roles below fails.
        onSaved(saved);
        saved = await api<PortalUser>(`/portal/admin/users/${user.id}/roles`, {
          method: "PUT",
          body: { roles: toInput(roles) },
        });
        toast.success("Changes saved");
      } else {
        saved = await api<PortalUser>("/portal/admin/users", {
          method: "POST",
          body: {
            name: name.trim(),
            email: email.trim().toLowerCase(),
            ...(phone.trim() ? { phone: phone.trim() } : {}),
            isSuperAdmin,
            roles: toInput(roles),
          },
        });
        toast.success(
          `Account created. We've emailed ${saved.email} a link to set a password.`,
        );
      }
      onSaved(saved);
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle className="text-heading-md">
          {editing ? "Edit account" : "Create portal account"}
        </DialogTitle>
        <DialogDescription>
          {editing
            ? "Change this person's details and what they can manage."
            : "We'll email them a link to set their own password. The link works for 72 hours."}
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={onSubmit} className="min-w-0 space-y-6" noValidate>
        <FormError message={error} />

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="user-name">Full name</Label>
            <Input
              id="user-name"
              value={name}
              maxLength={120}
              onChange={(e) => setName(e.target.value)}
              aria-invalid={showErrors && Boolean(nameError)}
            />
            {showErrors && nameError ? (
              <p className="text-body-sm text-error">{nameError}</p>
            ) : null}
          </div>
          <div className="space-y-2">
            <Label htmlFor="user-email">Email</Label>
            <Input
              id="user-email"
              type="email"
              value={email}
              maxLength={254}
              disabled={editing}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={showErrors && Boolean(emailError)}
            />
            {showErrors && emailError ? (
              <p className="text-body-sm text-error">{emailError}</p>
            ) : null}
            {editing ? (
              <p className="text-body-sm text-muted-foreground">
                Email can&apos;t be changed.
              </p>
            ) : null}
          </div>
          <div className="space-y-2">
            <Label htmlFor="user-phone">Phone (Optional)</Label>
            <Input
              id="user-phone"
              type="tel"
              value={phone}
              maxLength={30}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+94 77 123 4567"
            />
          </div>
        </div>

        <div className="space-y-3">
          <h3 className="text-label-section text-contrast">Roles</h3>
          <RolesEditor
            roles={roles}
            onChange={setRoles}
            districts={districts}
            clubs={clubs}
            nationalProjects={nationalProjects}
            showErrors={showErrors}
          />
        </div>

        <label className="flex items-start justify-between gap-4 rounded-md border p-4">
          <span>
            <span className="block text-body-md-strong text-contrast">
              Super admin
            </span>
            <span className="mt-1 block text-body-sm text-muted-foreground">
              {isSelf
                ? "You can't remove your own super admin access."
                : "Can create portal accounts and manage everything. Give this to as few people as possible."}
            </span>
          </span>
          <Switch
            checked={isSuperAdmin}
            onCheckedChange={setIsSuperAdmin}
            disabled={isSelf}
          />
        </label>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={saving}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? "Saving…" : editing ? "Save changes" : "Create account"}
          </Button>
        </DialogFooter>
      </form>
    </>
  );
}
