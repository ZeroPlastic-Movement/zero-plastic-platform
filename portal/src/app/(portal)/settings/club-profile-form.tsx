"use client";

import { useEffect, useMemo, useState } from "react";
import { LockIcon } from "lucide-react";
import { toast } from "sonner";
import { chapterTypeLabel } from "@/components/chapter-badges";
import { FormError } from "@/components/form-error";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api, errorMessage } from "@/lib/api";
import type { ClubDetails } from "@/lib/types";

interface Draft {
  name: string;
  about: string;
  contactEmail: string;
  contactPhone: string;
}

type Field = keyof Draft;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function errorsFor(d: Draft): Partial<Record<Field, string>> {
  const e: Partial<Record<Field, string>> = {};
  if (!d.name.trim()) e.name = "Enter the club name";
  if (!d.contactEmail.trim()) e.contactEmail = "Enter a contact email";
  else if (!EMAIL_RE.test(d.contactEmail.trim()))
    e.contactEmail = "Enter a valid email";
  return e;
}

function fromClub(c: ClubDetails): Draft {
  return {
    name: c.name,
    about: c.about ?? "",
    contactEmail: c.contactEmail ?? "",
    contactPhone: c.contactPhone ?? "",
  };
}

/** Club profile tab (design: Club Settings 1 to 4). Type and district are locked. */
export function ClubProfileForm({
  club,
  onSaved,
  onDirtyChange,
}: {
  club: ClubDetails;
  onSaved: (c: ClubDetails) => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const saved = useMemo(() => fromClub(club), [club]);
  const [draft, setDraft] = useState<Draft>(saved);
  const [touched, setTouched] = useState<Partial<Record<Field, boolean>>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const dirty = (Object.keys(saved) as Field[]).some(
    (k) => draft[k].trim() !== saved[k].trim(),
  );
  const errors = errorsFor(draft);

  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);

  const set =
    (field: Field) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setDraft((d) => ({ ...d, [field]: e.target.value }));
  const blur = (field: Field) => () =>
    setTouched((t) => ({ ...t, [field]: true }));
  const shown = (field: Field) => (touched[field] ? errors[field] : undefined);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setTouched({ name: true, contactEmail: true });
    if (Object.keys(errors).length > 0) return;
    setSaving(true);
    setError(null);
    try {
      const res = await api<ClubDetails>(`/portal/clubs/${club.id}`, {
        method: "PATCH",
        body: {
          name: draft.name.trim(),
          about: draft.about.trim(),
          contactEmail: draft.contactEmail.trim().toLowerCase(),
          contactPhone: draft.contactPhone.trim(),
        },
      });
      onSaved(res);
      setTouched({});
      toast.success(
        "Club profile saved. Volunteers see the new details on their My club page.",
        { duration: 4000 },
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="space-y-6 rounded-md border bg-card p-6"
    >
      <FormError message={error} />

      <div className="space-y-2">
        <Label htmlFor="club-name">Club name</Label>
        <Input
          id="club-name"
          value={draft.name}
          maxLength={120}
          onChange={set("name")}
          onBlur={blur("name")}
          aria-invalid={Boolean(shown("name"))}
        />
        {shown("name") ? (
          <p className="text-body-sm text-error">{shown("name")}</p>
        ) : null}
      </div>

      <div className="space-y-2">
        <Label htmlFor="club-about">About (Optional)</Label>
        <Textarea
          id="club-about"
          value={draft.about}
          maxLength={2000}
          rows={5}
          onChange={set("about")}
          placeholder="What the club does, where and when it meets."
        />
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="club-email">Contact email</Label>
          <Input
            id="club-email"
            type="email"
            value={draft.contactEmail}
            maxLength={254}
            onChange={set("contactEmail")}
            onBlur={blur("contactEmail")}
            aria-invalid={Boolean(shown("contactEmail"))}
          />
          {shown("contactEmail") ? (
            <p className="text-body-sm text-error">{shown("contactEmail")}</p>
          ) : null}
        </div>
        <div className="space-y-2">
          <Label htmlFor="club-phone">Contact phone (Optional)</Label>
          <Input
            id="club-phone"
            value={draft.contactPhone}
            maxLength={30}
            onChange={set("contactPhone")}
          />
        </div>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <Locked
          label="Club type"
          value={
            chapterTypeLabel(club.type) +
            (club.university ? ` · ${club.university}` : "")
          }
        />
        <Locked label="District" value={club.district.name} />
      </div>
      <p className="text-body-sm text-muted-foreground">
        Club type and district are set by the national team and the District
        Director.
      </p>

      <div className="flex justify-end gap-3 border-t pt-6">
        {dirty ? (
          <Button
            type="button"
            variant="outline"
            disabled={saving}
            onClick={() => {
              setDraft(saved);
              setTouched({});
            }}
          >
            Discard changes
          </Button>
        ) : null}
        <Button type="submit" disabled={!dirty || saving}>
          {saving ? "Saving…" : "Save changes"}
        </Button>
      </div>
    </form>
  );
}

function Locked({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-2">
      <Label>{label}</Label>
      <div className="flex items-center justify-between rounded-md border bg-muted px-4 py-3 text-body-md">
        <span className="truncate">{value}</span>
        <LockIcon
          className="size-4 shrink-0 text-icon-subtle"
          aria-label="Locked"
        />
      </div>
    </div>
  );
}
