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
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { api, errorMessage } from "@/lib/api";
import type { ClubDetails, ClubSummary } from "@/lib/types";
import { cn } from "@/lib/utils";
import {
  ChapterFields,
  chapterErrors,
  type ChapterDraft,
} from "../chapter-fields";

interface BaseProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  club: ClubDetails;
}

// Each dialog's form mounts when it opens, so it starts from the chapter's saved values.

export function EditChapterDialog(
  props: BaseProps & { typeLocked: boolean; onSaved: (c: ClubDetails) => void },
) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[640px]">
        <EditChapterForm {...props} />
      </DialogContent>
    </Dialog>
  );
}

function EditChapterForm({
  club,
  onOpenChange,
  typeLocked,
  onSaved,
}: BaseProps & { typeLocked: boolean; onSaved: (c: ClubDetails) => void }) {
  const [draft, setDraft] = useState<ChapterDraft>({
    name: club.name,
    about: club.about ?? "",
    type: club.type,
    university: club.university ?? "",
    contactEmail: club.contactEmail ?? "",
    contactPhone: club.contactPhone ?? "",
  });
  const [showErrors, setShowErrors] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setShowErrors(true);
    if (Object.keys(chapterErrors(draft)).length > 0) return;
    const body: Record<string, string> = {
      name: draft.name.trim(),
      about: draft.about.trim(),
      contactPhone: draft.contactPhone.trim(),
    };
    // The API keeps a contact email once set; it can be changed but not cleared.
    if (draft.contactEmail.trim())
      body.contactEmail = draft.contactEmail.trim().toLowerCase();
    if (!typeLocked && draft.type) {
      body.type = draft.type;
      if (draft.type === "UNIVERSITY")
        body.university = draft.university.trim();
    }
    setSaving(true);
    setError(null);
    try {
      const saved = await api<ClubDetails>(`/portal/clubs/${club.id}`, {
        method: "PATCH",
        body,
      });
      onSaved(saved);
      toast.success("Chapter details saved");
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-6" noValidate>
      <DialogHeader>
        <DialogTitle className="text-heading-md">
          Edit chapter details
        </DialogTitle>
        <DialogDescription>
          Volunteers see the new details on their My club page.
        </DialogDescription>
      </DialogHeader>
      <FormError message={error} />
      <ChapterFields
        draft={draft}
        onChange={setDraft}
        showErrors={showErrors}
        typeLocked={typeLocked}
      />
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
          {saving ? "Saving…" : "Save changes"}
        </Button>
      </DialogFooter>
    </form>
  );
}

type VolunteerChoice = "KEEP" | "MOVE" | "LET_PICK";

export function DeactivateDialog(
  props: BaseProps & {
    siblings: ClubSummary[];
    onSaved: (c: ClubDetails) => void;
  },
) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-[560px]">
        <DeactivateForm {...props} />
      </DialogContent>
    </Dialog>
  );
}

function DeactivateForm({
  club,
  siblings,
  onOpenChange,
  onSaved,
}: BaseProps & { siblings: ClubSummary[]; onSaved: (c: ClubDetails) => void }) {
  const [choice, setChoice] = useState<VolunteerChoice>("KEEP");
  const [target, setTarget] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const count = club.stats.volunteers;

  const options: Array<{
    value: VolunteerChoice;
    label: string;
    disabled?: boolean;
  }> = [
    {
      value: "KEEP",
      label: "Keep them, chapter paused · they come back when it's active",
    },
    {
      value: "MOVE",
      label: "Move all to another chapter",
      disabled: siblings.length === 0,
    },
    {
      value: "LET_PICK",
      label:
        "Let each volunteer pick a new chapter · asked next time they open the app",
    },
  ];

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (choice === "MOVE" && !target) {
      setError("Pick the chapter to move the Volunteers to.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const saved = await api<ClubDetails>(
        `/portal/clubs/${club.id}/deactivate`,
        {
          method: "POST",
          body: {
            volunteers: choice,
            ...(choice === "MOVE" ? { moveToClubId: target } : {}),
          },
        },
      );
      onSaved(saved);
      toast.success(`${club.name} deactivated`);
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5" noValidate>
      <DialogHeader>
        <DialogTitle className="text-heading-md">
          Deactivate {club.name}?
        </DialogTitle>
        <DialogDescription>
          The chapter is hidden from sign up and can&apos;t create projects. You
          can activate it again any time.
        </DialogDescription>
      </DialogHeader>
      <FormError message={error} />
      <fieldset className="space-y-3">
        <legend className="mb-3 text-body-md-strong text-contrast">
          What happens to the {count} {count === 1 ? "volunteer" : "volunteers"}
          ?
        </legend>
        <RadioGroup
          value={choice}
          onValueChange={(v: VolunteerChoice) => setChoice(v)}
          className="gap-2"
        >
          {options.map((o) => (
            <label
              key={o.value}
              className={cn(
                "flex cursor-pointer items-center gap-3 rounded-md border bg-surface px-4 py-3 text-body-md",
                choice === o.value && "border-control bg-accent",
                o.disabled && "cursor-not-allowed opacity-60",
              )}
            >
              <RadioGroupItem value={o.value} disabled={o.disabled} />
              <span>
                {o.label}
                {o.disabled ? (
                  <span className="block text-body-sm text-muted-foreground">
                    No other active chapter in this district.
                  </span>
                ) : null}
              </span>
            </label>
          ))}
        </RadioGroup>
      </fieldset>
      {choice === "MOVE" ? (
        <div className="space-y-2">
          <Label htmlFor="move-target">Move volunteers to</Label>
          <Select value={target} onValueChange={setTarget}>
            <SelectTrigger id="move-target">
              <SelectValue placeholder="Choose a chapter" />
            </SelectTrigger>
            <SelectContent>
              {siblings.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : null}
      <p className="text-body-sm text-muted-foreground">
        Open join requests are closed.
      </p>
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
          {saving ? "Deactivating…" : "Deactivate"}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function ActivateDialog({
  open,
  onOpenChange,
  club,
  onSaved,
}: BaseProps & { onSaved: (c: ClubDetails) => void }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function activate() {
    setSaving(true);
    setError(null);
    try {
      const saved = await api<ClubDetails>(
        `/portal/clubs/${club.id}/activate`,
        { method: "POST" },
      );
      onSaved(saved);
      toast.success(`${club.name} is active again`);
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) setError(null);
        onOpenChange(o);
      }}
    >
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle className="text-heading-md">
            Activate {club.name}?
          </DialogTitle>
          <DialogDescription>
            The chapter shows in volunteer sign up again and its leaders can
            create projects.
          </DialogDescription>
        </DialogHeader>
        <FormError message={error} />
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={saving}
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={() => void activate()}
            disabled={saving}
          >
            {saving ? "Activating…" : "Activate chapter"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function DeleteDialog(props: BaseProps & { onDeleted: () => void }) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-[480px]">
        <DeleteForm {...props} />
      </DialogContent>
    </Dialog>
  );
}

function DeleteForm({
  club,
  onOpenChange,
  onDeleted,
}: BaseProps & { onDeleted: () => void }) {
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const matches = confirm.trim() === club.name;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!matches) return;
    setSaving(true);
    setError(null);
    try {
      await api(`/portal/clubs/${club.id}`, {
        method: "DELETE",
        body: { confirmName: confirm.trim() },
      });
      onOpenChange(false);
      onDeleted();
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5" noValidate>
      <DialogHeader>
        <DialogTitle className="text-heading-md">
          Delete {club.name}?
        </DialogTitle>
        <DialogDescription>
          Only for a chapter created by mistake. A chapter that has had
          volunteers can only be deactivated. Its leader roles and open join
          requests are removed. This can&apos;t be undone.
        </DialogDescription>
      </DialogHeader>
      <FormError message={error} />
      <div className="space-y-2">
        <Label htmlFor="delete-confirm">
          Type <strong className="text-contrast">{club.name}</strong> to confirm
        </Label>
        <Input
          id="delete-confirm"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          autoComplete="off"
        />
      </div>
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          onClick={() => onOpenChange(false)}
          disabled={saving}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          variant="destructive"
          disabled={saving || !matches}
        >
          {saving ? "Deleting…" : "Delete chapter"}
        </Button>
      </DialogFooter>
    </form>
  );
}
