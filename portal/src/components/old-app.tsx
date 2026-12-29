"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { FormError } from "@/components/form-error";
import { Badge } from "@/components/ui/badge";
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
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { VolunteerAvatar, formatDate } from "@/components/volunteer-badges";
import { api, errorMessage } from "@/lib/api";
import type {
  OldAppCandidate,
  OldAppEntry,
  OldAppRecord,
  OldAppRecordDetails,
  VolunteerOldApp,
} from "@/lib/types";

// Old app history: pieces shared by the "Old app records" page and the Volunteer's profile.

export function fmt(n: number) {
  return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

export function count(n: number, one: string, many = `${one}s`) {
  return `${fmt(n)} ${n === 1 ? one : many}`;
}

/** Why an old project's marks don't count. */
export const NOT_COUNTED = {
  TEST: "a test project",
  DECIDED: "left out by the national team",
} as const;

/** Name, contact and totals of one old record. */
export function OldRecordText({
  r,
  why,
}: {
  r: OldAppRecord;
  why?: OldAppCandidate["why"];
}) {
  return (
    <div className="min-w-0 space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-body-md-strong text-contrast">
          {r.name || "No name"}
        </span>
        {r.linked ? <Badge data-tone="muted">Already linked</Badge> : null}
        {why?.email ? <Badge data-tone="brand">Same email</Badge> : null}
        {!why?.email && why?.similarEmail ? (
          <Badge data-tone="amber">Mistyped email</Badge>
        ) : null}
        {why?.mobile ? <Badge data-tone="brand">Same mobile</Badge> : null}
        {why?.givenEmail ? (
          <Badge data-tone="brand">Email they gave</Badge>
        ) : null}
        {why?.givenMobile ? (
          <Badge data-tone="brand">Number they gave</Badge>
        ) : null}
        {why?.fullName ? (
          <Badge data-tone="brand">Same full name</Badge>
        ) : why?.name ? (
          <Badge data-tone="brand">Similar name</Badge>
        ) : null}
        {why?.sameClub ? <Badge data-tone="outlined">Same club</Badge> : null}
        {why?.sameDistrict ? (
          <Badge data-tone="outlined">Same district</Badge>
        ) : null}
      </div>
      <p className="break-words text-body-sm text-muted-foreground">
        {[r.email, r.mobile, r.organisation, r.district]
          .filter(Boolean)
          .join(" · ") || "No contact details"}
      </p>
      <p className="text-body-sm text-contrast">
        {fmt(r.points)} points · {count(r.projects, "project")}
        {r.since ? ` · since ${formatDate(r.since)}` : ""}
        {r.volunteerNumber ? ` · ${r.volunteerNumber}` : ""} · old account {r.id}
      </p>
    </div>
  );
}

function how(e: OldAppEntry): string {
  const parts: string[] = [];
  if (e.checkedIn && e.checkedOut)
    parts.push(`Checked in and out: ${fmt(e.attendedMarks)}`);
  else if (e.checkedIn)
    parts.push(
      `No check-out, so the project's ${fmt(e.assignedMarks)} marks were given`,
    );
  if (e.handMarks)
    parts.push(
      `added by hand: ${fmt(e.handMarks)}${e.note ? ` (${e.note})` : ""}`,
    );
  const text = parts.join(", ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Projects of one old record, newest first. */
export function OldEntries({
  entries,
  onCorrect,
}: {
  entries: OldAppEntry[];
  onCorrect?: (e: OldAppEntry) => void;
}) {
  if (!entries.length)
    return (
      <p className="py-3 text-body-md text-muted-foreground">
        This old record has no projects.
      </p>
    );
  return (
    <ul className="divide-y">
      {entries.map((e) => (
        <li key={e.id} className="flex items-start justify-between gap-4 py-3">
          <div className="min-w-0 space-y-1">
            <p className="break-words text-body-md text-contrast">
              {e.project ?? "Old app project (name not kept)"}
            </p>
            <p className="break-words text-body-sm text-muted-foreground">
              {[e.date ? formatDate(e.date) : "No date", e.place]
                .filter(Boolean)
                .join(" · ")}
            </p>
            <p className="break-words text-body-sm text-muted-foreground">
              {how(e)}
            </p>
            {e.corrected ? (
              <p className="text-body-sm text-contrast">
                Checked {formatDate(e.corrected.at)}
                {e.points !== e.marks ? `, changed from ${fmt(e.marks)}` : ""}
                {e.corrected.reason ? `: ${e.corrected.reason}` : ""}
              </p>
            ) : null}
            {e.notCounted ? (
              <p className="text-body-sm text-contrast">
                Not counted: {NOT_COUNTED[e.notCounted]}.
              </p>
            ) : null}
            {e.duplicate ? (
              <p className="text-body-sm text-contrast">
                Not counted: the same project is on their other old record.
              </p>
            ) : null}
          </div>
          <div className="flex shrink-0 flex-col items-end gap-2">
            <span
              className={`text-body-md-strong ${e.duplicate || e.notCounted ? "text-muted-foreground line-through" : "text-contrast"}`}
            >
              +{fmt(e.points)}
            </span>
            {e.needsCheck && !e.notCounted ? (
              <Badge data-tone="amber">To check</Badge>
            ) : null}
            {onCorrect ? (
              <Button size="sm" variant="outline" onClick={() => onCorrect(e)}>
                {e.needsCheck ? "Check" : "Change"}
              </Button>
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

/** The account in this app, next to the old record. */
function ThisAccount({ a }: { a: NonNullable<VolunteerOldApp["account"]> }) {
  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3">
        <VolunteerAvatar name={a.name} photoUrl={a.photoUrl} size={64} />
        <div className="min-w-0 space-y-1">
          <p className="text-body-md-strong text-contrast">
            {a.name ?? "No name"}
          </p>
          <p className="break-words text-body-sm text-muted-foreground">
            {[a.email, a.phone, a.club ?? "No club", a.district]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <p className="text-body-sm text-contrast">
            {fmt(a.points)} points · signed up {formatDate(a.joinedAt)}
          </p>
        </div>
      </div>
      {a.projects.length ? (
        <ul className="divide-y border-t">
          {a.projects.map((p) => (
            <li key={p.id} className="py-3">
              <p className="break-words text-body-md text-contrast">
                {p.title ?? "Project"}
              </p>
              <p className="text-body-sm text-muted-foreground">
                {p.date ? formatDate(p.date) : "No date"}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="border-t py-3 text-body-md text-muted-foreground">
          No projects in this app yet.
        </p>
      )}
    </div>
  );
}

/** Opens one old record with its projects, to compare before linking it. */
export function OldRecordDialog({
  oldId,
  linkTo,
  onOpenChange,
  onLinked,
}: {
  oldId: number | null;
  /** The account it would be linked to. None: only look. */
  linkTo?: { userId: string; name: string };
  onOpenChange: (open: boolean) => void;
  onLinked?: () => void;
}) {
  const [record, setRecord] = useState<OldAppRecordDetails | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState("");
  const [account, setAccount] = useState<VolunteerOldApp["account"]>();
  const userId = linkTo?.userId;

  useEffect(() => {
    if (oldId === null || !userId) return;
    let current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setAccount(undefined);
    setNote("");
    api<VolunteerOldApp>(`/portal/volunteers/${userId}/old-app`)
      .then((r) => current && setAccount(r.account))
      .catch((err) => current && setError(errorMessage(err)));
    return () => {
      current = false;
    };
  }, [oldId, userId]);

  useEffect(() => {
    if (oldId === null) return;
    let current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRecord(null);
    setError(null);
    api<OldAppRecordDetails>(`/portal/old-app/volunteers/${oldId}`)
      .then((r) => current && setRecord(r))
      .catch((err) => current && setError(errorMessage(err)));
    return () => {
      current = false;
    };
  }, [oldId]);

  async function link() {
    if (!linkTo || !record) return;
    setSaving(true);
    try {
      await api(`/portal/volunteers/${linkTo.userId}/old-app/link`, {
        method: "POST",
        body: { oldId: record.id, note: note.trim() },
      });
      toast.success(
        `${fmt(record.points)} points and ${count(record.projects, "project")} added to ${linkTo.name}`,
      );
      onOpenChange(false);
      onLinked?.();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={oldId !== null} onOpenChange={onOpenChange}>
      <DialogContent
        className={`max-h-[88vh] overflow-y-auto ${linkTo ? "sm:max-w-[920px]" : "sm:max-w-[640px]"}`}
      >
        <DialogHeader>
          <DialogTitle>
            {linkTo ? "Is this the same person?" : "Old app record"}
          </DialogTitle>
          <DialogDescription>
            {linkTo
              ? `Link it only if you're sure this is ${linkTo.name}. If not, ask them about these projects first.`
              : "What the old app kept for this Volunteer."}
          </DialogDescription>
        </DialogHeader>
        <FormError message={error} />
        {record ? (
          <div
            className={linkTo ? "grid items-start gap-6 sm:grid-cols-2" : ""}
          >
            {linkTo ? (
              <section className="space-y-3">
                <h3 className="text-label-section text-contrast">
                  Account in this app
                </h3>
                {account ? (
                  <ThisAccount a={account} />
                ) : (
                  <Skeleton className="h-24 w-full" />
                )}
              </section>
            ) : null}
            <div className="space-y-4">
              {linkTo ? (
                <h3 className="text-label-section text-contrast">
                  Old app record
                </h3>
              ) : null}
              <OldRecordText r={record} />
              <p className="text-body-sm text-muted-foreground">
                The old app showed {fmt(record.oldAppTotal)} marks. Check-ins
                without a check-out now also get their project&apos;s marks.
              </p>
              <div className="border-t">
                <OldEntries entries={record.entries} />
              </div>
            </div>
          </div>
        ) : error ? null : (
          <Skeleton className="h-48 w-full" />
        )}
        {linkTo && record && !record.linked ? (
          <div className="space-y-2">
            <Label htmlFor="link-note">
              How did you check that it is the same person?
            </Label>
            <Textarea
              id="link-note"
              value={note}
              maxLength={500}
              placeholder="e.g. I know them, and they named two of these projects"
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          {linkTo && record && !record.linked ? (
            <Button
              disabled={saving || note.trim().length < 3}
              onClick={() => void link()}
            >
              Link to {linkTo.name}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Search the old records by name, email or mobile number. */
export function OldRecordSearch({
  onOpen,
}: {
  onOpen: (r: OldAppRecord) => void;
}) {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<OldAppRecord[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function search(e: React.FormEvent) {
    e.preventDefault();
    if (q.trim().length < 3) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ items: OldAppRecord[] }>(
        `/portal/old-app/volunteers?q=${encodeURIComponent(q.trim())}`,
      );
      setItems(r.items);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <form className="flex gap-2" onSubmit={(e) => void search(e)}>
        <Input
          aria-label="Search old app records"
          placeholder="Name, email or mobile number in the old app"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <Button type="submit" disabled={q.trim().length < 3 || busy}>
          Search
        </Button>
      </form>
      <FormError message={error} />
      {items ? (
        items.length ? (
          <ul className="divide-y rounded-md border bg-card">
            {items.map((r) => (
              <li
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              >
                <OldRecordText r={r} />
                <Button size="sm" variant="outline" onClick={() => onOpen(r)}>
                  See projects
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-body-md text-muted-foreground">
            No old record found. Try only the first name, or the email or number
            they used then.
          </p>
        )
      ) : null}
      {items?.length === 30 ? (
        <p className="text-body-sm text-muted-foreground">
          Only the first 30 are shown. Add more of the name to narrow it down.
        </p>
      ) : null}
    </div>
  );
}

/** Sets the final marks of one old entry, or confirms them as they are (national team). */
export function CorrectMarksDialog({
  entry,
  onOpenChange,
  onDone,
}: {
  entry: OldAppEntry | null;
  onOpenChange: (open: boolean) => void;
  onDone: () => void;
}) {
  return (
    <Dialog open={!!entry} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[520px]">
        {entry ? (
          <CorrectForm
            key={entry.id}
            entry={entry}
            onCancel={() => onOpenChange(false)}
            onDone={onDone}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function CorrectForm({
  entry,
  onCancel,
  onDone,
}: {
  entry: OldAppEntry;
  onCancel: () => void;
  onDone: () => void;
}) {
  const [points, setPoints] = useState(String(entry.points));
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const ok = /^\d+(\.\d{1,2})?$/.test(points) && reason.trim().length >= 3;

  async function save() {
    setSaving(true);
    try {
      await api(`/portal/old-app/entries/${entry.id}`, {
        method: "PUT",
        body: { points: Number(points), reason: reason.trim() },
      });
      toast.success("Marks saved");
      onDone();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Check these marks</DialogTitle>
        <DialogDescription>
          {entry.project ?? "Old app project"}. {how(entry)}. Keep the number if
          it&apos;s right, or enter the right one. The old number stays on
          record.
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="old-marks">Marks that count</Label>
          <Input
            id="old-marks"
            inputMode="decimal"
            value={points}
            onChange={(e) => setPoints(e.target.value.replace(/[^\d.]/g, ""))}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="old-reason">Reason</Label>
          <Textarea
            id="old-reason"
            value={reason}
            maxLength={300}
            placeholder="e.g. Total of all projects, checked with the Coordinator"
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button disabled={!ok || saving} onClick={() => void save()}>
          Save marks
        </Button>
      </DialogFooter>
    </>
  );
}
