"use client";

import { useState } from "react";
import { PhoneIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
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
import { VolunteerAvatar, volunteerName } from "@/components/volunteer-badges";
import { VolunteerPicker } from "@/components/volunteer-picker";
import { isProjectLeader, isProjectOverseer } from "@/lib/access";
import { api, errorMessage } from "@/lib/api";
import type {
  ClubVolunteer,
  CommitteeRole,
  PortalProject,
  PortalUser,
} from "@/lib/types";

const ROLE_TITLES = [
  "Project head",
  "Deputy project head",
  "Secretary",
  "Treasurer",
  "Logistics",
  "Design and media",
  "Compère",
  "Questions and content",
  "Volunteer coordinator",
];

/** Chapter leaders and the District team manage a project's committee. */
export function canManageClubOf(
  user: PortalUser | null,
  p: PortalProject,
): boolean {
  if (!user) return false;
  return isProjectLeader(user, p) || isProjectOverseer(user, p);
}

export function CommitteeCard({
  project,
  canEdit,
  onChanged,
}: {
  project: PortalProject;
  canEdit: boolean;
  onChanged: () => void;
}) {
  const committee = project.committee ?? [];
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  async function remove(r: CommitteeRole) {
    setBusy(r.id);
    try {
      await api(`/portal/committee/${r.id}`, { method: "DELETE" });
      toast.success(`${r.title} removed from the committee`);
      onChanged();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  if (!committee.length && !canEdit) return null;
  return (
    <section className="rounded-md border bg-card p-6">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-heading-sm text-contrast">Organizing committee</h2>
        {canEdit ? (
          <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
            <PlusIcon /> Add
          </Button>
        ) : null}
      </div>
      {committee.length ? (
        <ul className="mt-3 divide-y">
          {committee.map((r) => (
            <li key={r.id} className="flex items-center gap-3 py-3">
              <VolunteerAvatar name={r.name} photoUrl={r.photoUrl} verified={r.verified} size={36} />
              <div className="min-w-0 flex-1">
                <p className="text-body-md-strong text-contrast">{r.title}</p>
                <p className="text-body-sm text-muted-foreground">
                  {r.name ?? "Volunteer"}
                </p>
              </div>
              {r.contactPhone ? (
                <a
                  href={`tel:${r.contactPhone.replace(/\s/g, "")}`}
                  className="flex items-center gap-1 text-body-sm text-link hover:underline"
                >
                  <PhoneIcon className="size-4" /> {r.contactPhone}
                </a>
              ) : null}
              {canEdit ? (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove ${r.title}`}
                  disabled={busy === r.id}
                  onClick={() => void remove(r)}
                >
                  <Trash2Icon />
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-body-md text-muted-foreground">
          Add who organizes this project (Project head, Deputy, Design...). It
          shows on the project in the app, and on each Volunteer&apos;s record.
        </p>
      )}
      {canEdit ? (
        <AddRoleDialog
          open={adding}
          project={project}
          onOpenChange={setAdding}
          onDone={() => {
            setAdding(false);
            onChanged();
          }}
        />
      ) : null}
    </section>
  );
}

function AddRoleDialog({
  open,
  project,
  onOpenChange,
  onDone,
}: {
  open: boolean;
  project: PortalProject;
  onOpenChange: (open: boolean) => void;
  onDone: () => void;
}) {
  const [picked, setPicked] = useState<ClubVolunteer | null>(null);
  const [title, setTitle] = useState("");
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);

  async function save() {
    if (!picked) return;
    setSaving(true);
    try {
      await api(`/portal/projects/${project.id}/committee`, {
        method: "POST",
        body: {
          userId: picked.userId,
          title: title.trim(),
          contactPhone: phone.trim() || null,
        },
      });
      toast.success(`${volunteerName(picked)} added as ${title.trim()}`);
      setPicked(null);
      setTitle("");
      setPhone("");
      onDone();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle>Add to the organizing committee</DialogTitle>
          <DialogDescription>
            {project.club
              ? `Pick one of ${project.club.name}'s Volunteers and their role.`
              : "Pick a Volunteer from any chapter and their role."}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="committee-search">Volunteer</Label>
            <VolunteerPicker
              clubId={project.club?.id ?? null}
              projectId={project.id}
              picked={picked}
              onPick={(v) => {
                setPicked(v);
                setPhone(v?.phone ?? "");
              }}
              inputId="committee-search"
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="committee-title">Role</Label>
              <Input
                id="committee-title"
                list="committee-titles"
                value={title}
                maxLength={60}
                placeholder="e.g. Project head"
                onChange={(e) => setTitle(e.target.value)}
              />
              <datalist id="committee-titles">
                {ROLE_TITLES.map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </div>
            <div className="space-y-2">
              <Label htmlFor="committee-phone">Contact number</Label>
              <Input
                id="committee-phone"
                value={phone}
                maxLength={20}
                placeholder="+94 77 123 4567"
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={!picked || title.trim().length < 2 || saving}
            onClick={() => void save()}
          >
            Add
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
