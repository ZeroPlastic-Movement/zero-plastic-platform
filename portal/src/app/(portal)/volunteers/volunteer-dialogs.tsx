"use client";

import { useEffect, useState } from "react";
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
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  VolunteerAvatar,
  formatDate,
  volunteerName,
} from "@/components/volunteer-badges";
import { api, errorMessage } from "@/lib/api";
import { VOLUNTEERS_CHANGED } from "@/lib/events";
import type { ClubListItem, ClubVolunteer } from "@/lib/types";

export type VolunteerAction =
  | "approve"
  | "reject"
  | "suspend"
  | "activate"
  | "remove"
  | "move"
  | "verify-student"
  | "reject-student-id"
  | "unverify-student";

const DONE: Record<VolunteerAction, string> = {
  approve: "approved",
  reject: "rejected",
  suspend: "suspended",
  activate: "active again",
  remove: "removed from the chapter",
  move: "moved",
  "verify-student": "verified as a student",
  "reject-student-id": "not verified: they see your reason in the app",
  "unverify-student": "no longer verified",
};

/** Runs one Volunteer action against the API and shows a toast. Throws on failure. */
export async function runVolunteerAction(
  clubId: string,
  volunteer: ClubVolunteer,
  action: VolunteerAction,
  body?: Record<string, string>,
) {
  await api(
    `/portal/clubs/${clubId}/volunteers/${volunteer.membershipId}/${action}`,
    {
      method: "POST",
      body: body ?? {},
    },
  );
  toast.success(`${volunteerName(volunteer)} is ${DONE[action]}`);
  // Lets the sidebar badge refresh its "waiting for approval" count.
  window.dispatchEvent(new Event(VOLUNTEERS_CHANGED));
}

interface DialogProps {
  clubId: string;
  volunteer: ClubVolunteer | null;
  onOpenChange: (open: boolean) => void;
  onDone: () => void;
}

/** Popup with the join request details (university chapters). */
export function QuickViewDialog({
  volunteer,
  onOpenChange,
  onApprove,
  onReject,
  busy,
}: {
  volunteer: ClubVolunteer | null;
  onOpenChange: (open: boolean) => void;
  onApprove: (v: ClubVolunteer) => void;
  onReject: (v: ClubVolunteer) => void;
  busy: boolean;
}) {
  const v = volunteer;
  return (
    <Dialog open={v !== null} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[520px]">
        {v ? (
          <>
            <DialogHeader>
              <div className="flex items-center gap-3">
                <VolunteerAvatar
                  name={v.name}
                  photoUrl={v.photoUrl}
                  verified={v.verified}
                  size={48}
                />
                <div className="min-w-0 text-left">
                  <DialogTitle className="text-heading-md">
                    {volunteerName(v)}
                  </DialogTitle>
                  <DialogDescription>
                    Wants to join this chapter
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>
            <dl className="grid grid-cols-[150px_1fr] gap-x-4 gap-y-3 text-body-md">
              <Row label="Faculty and year">
                {[v.faculty, v.studyYear ? `Year ${v.studyYear}` : null]
                  .filter(Boolean)
                  .join(" · ") || "—"}
              </Row>
              <Row label="University email">{v.universityEmail ?? "—"}</Row>
              <Row label="Email">{v.email ?? "—"}</Row>
              <Row label="Phone">{v.phone ?? "—"}</Row>
              <Row label="Applied">{formatDate(v.requestedAt)}</Row>
              <Row label="Previous chapter">{v.previousClubName ?? "None"}</Row>
            </dl>
            <DialogFooter>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => onReject(v)}
              >
                Reject
              </Button>
              <Button disabled={busy} onClick={() => onApprove(v)}>
                Approve
              </Button>
            </DialogFooter>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/**
 * Mark a Volunteer as a verified student (President, Coordinator, District Director), with a
 * comment on what was checked: photo, profile details, student ID.
 */
export function VerifyStudentDialog(props: DialogProps) {
  const v = props.volunteer;
  return (
    <Dialog open={v !== null} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-[520px]">
        {v ? (
          <ReasonForm {...props} volunteer={v} kind="verify-student">
            <dl className="grid grid-cols-[150px_1fr] gap-x-4 gap-y-3 text-body-md">
              <Row label="Student ID">{v.studentId ?? "Not sent"}</Row>
              <Row label="Faculty and year">
                {[v.faculty, v.studyYear ? `Year ${v.studyYear}` : null]
                  .filter(Boolean)
                  .join(" · ") || "—"}
              </Row>
              <Row label="Email">{v.email ?? "—"}</Row>
              <Row label="Phone">{v.phone ?? "—"}</Row>
            </dl>
          </ReasonForm>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function Row({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words text-contrast">{children}</dd>
    </>
  );
}

/** Reject a join request: a reason is required, and the Volunteer sees it in the app. */
export function RejectDialog(props: DialogProps) {
  return (
    <Dialog open={props.volunteer !== null} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-[520px]">
        {props.volunteer ? (
          <ReasonForm {...props} volunteer={props.volunteer} kind="reject" />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/** Student ID could not be confirmed: the Volunteer sees the reason and can send it again. */
export function RejectStudentIdDialog(props: DialogProps) {
  return (
    <Dialog open={props.volunteer !== null} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-[520px]">
        {props.volunteer ? (
          <ReasonForm
            {...props}
            volunteer={props.volunteer}
            kind="reject-student-id"
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/** Take back a verification made by mistake. */
export function UnverifyStudentDialog(props: DialogProps) {
  return (
    <Dialog open={props.volunteer !== null} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-[520px]">
        {props.volunteer ? (
          <ReasonForm
            {...props}
            volunteer={props.volunteer}
            kind="unverify-student"
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export function SuspendDialog(props: DialogProps) {
  return (
    <Dialog open={props.volunteer !== null} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-[520px]">
        {props.volunteer ? (
          <ReasonForm {...props} volunteer={props.volunteer} kind="suspend" />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export function RemoveDialog(props: DialogProps) {
  return (
    <Dialog open={props.volunteer !== null} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-[520px]">
        {props.volunteer ? (
          <ReasonForm {...props} volunteer={props.volunteer} kind="remove" />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

const REASON_COPY = {
  "verify-student": {
    title: (n: string) => `Verify ${n} as a student?`,
    text: "Check their photo, profile details and student ID. Once verified, they can download their certificate and ask for recommendation letters.",
    label: "Comment: what did you check?",
    required: true,
    button: "Verify student",
  },
  "reject-student-id": {
    title: (n: string) => `Don't verify ${n}?`,
    text: "They stay in the chapter. They see your reason in the app and can send their student ID again, or use their university email.",
    label: "Reason",
    required: true,
    button: "Don't verify",
  },
  "unverify-student": {
    title: (n: string) => `Take back ${n}'s verification?`,
    text: "They need to verify again before downloading their certificate or letters. They see your reason in the app.",
    label: "Reason",
    required: true,
    button: "Take back",
  },
  reject: {
    title: (n: string) => `Reject ${n}?`,
    text: "They can't join this chapter. They see your reason in the app and can pick another chapter.",
    label: "Reason",
    required: true,
    button: "Reject",
  },
  suspend: {
    title: (n: string) => `Suspend ${n}?`,
    text: "They stay in the chapter but are paused, and can't switch chapters, until you activate them again. There's no end date.",
    label: "Reason (Optional)",
    required: false,
    button: "Suspend",
  },
  remove: {
    title: (n: string) => `Remove ${n} from the chapter?`,
    text: "Their account, points and gems stay. They pick a new chapter the next time they open the app.",
    label: "Reason (Optional)",
    required: false,
    button: "Remove from chapter",
  },
} as const;

function ReasonForm({
  clubId,
  volunteer,
  onOpenChange,
  onDone,
  kind,
  children,
}: DialogProps & {
  volunteer: ClubVolunteer;
  kind: keyof typeof REASON_COPY;
  children?: React.ReactNode;
}) {
  const copy = REASON_COPY[kind];
  const [reason, setReason] = useState("");
  const [showError, setShowError] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const fieldError =
    copy.required && reason.trim().length < 2
      ? kind === "verify-student"
        ? "Enter a comment"
        : "Enter a reason"
      : null;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setShowError(true);
    if (fieldError) return;
    setSaving(true);
    setError(null);
    try {
      await runVolunteerAction(
        clubId,
        volunteer,
        kind,
        reason.trim()
          ? { [kind === "verify-student" ? "note" : "reason"]: reason.trim() }
          : {},
      );
      onOpenChange(false);
      onDone();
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
          {copy.title(volunteerName(volunteer))}
        </DialogTitle>
        <DialogDescription>{copy.text}</DialogDescription>
      </DialogHeader>
      <FormError message={error} />
      {children}
      <div className="space-y-2">
        <Label htmlFor="volunteer-reason">{copy.label}</Label>
        <Textarea
          id="volunteer-reason"
          value={reason}
          maxLength={500}
          onChange={(e) => setReason(e.target.value)}
          aria-invalid={showError && fieldError ? true : undefined}
        />
        {showError && fieldError ? (
          <p className="text-body-sm text-destructive">{fieldError}</p>
        ) : null}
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
          variant={
            kind === "reject" ||
            kind === "reject-student-id" ||
            kind === "verify-student"
              ? "default"
              : "destructive"
          }
          disabled={saving}
        >
          {saving ? "Saving…" : copy.button}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** District Director only: move a Volunteer to another active chapter in the same district. */
export function MoveDialog(props: DialogProps & { districtId: string }) {
  return (
    <Dialog open={props.volunteer !== null} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-[520px]">
        {props.volunteer ? (
          <MoveForm {...props} volunteer={props.volunteer} />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function MoveForm({
  clubId,
  districtId,
  volunteer,
  onOpenChange,
  onDone,
}: DialogProps & { volunteer: ClubVolunteer; districtId: string }) {
  const [targets, setTargets] = useState<ClubListItem[] | null>(null);
  const [toClubId, setToClubId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let stale = false;
    api<ClubListItem[]>(`/portal/clubs?districtId=${districtId}&status=ACTIVE`)
      .then((list) => {
        if (!stale) setTargets(list.filter((c) => c.id !== clubId));
      })
      .catch((err) => {
        if (!stale) setError(errorMessage(err));
      });
    return () => {
      stale = true;
    };
  }, [clubId, districtId]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!toClubId) return;
    setSaving(true);
    setError(null);
    try {
      await runVolunteerAction(clubId, volunteer, "move", { toClubId });
      onOpenChange(false);
      onDone();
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
          Move {volunteerName(volunteer)}
        </DialogTitle>
        <DialogDescription>
          They join the chapter you pick straight away, with the same status.
          This chapter&apos;s history stays as it is.
        </DialogDescription>
      </DialogHeader>
      <FormError message={error} />
      <div className="space-y-2">
        <Label htmlFor="move-target">Move to</Label>
        {targets && targets.length === 0 ? (
          <p className="text-body-md text-muted-foreground">
            There&apos;s no other active chapter in this district.
          </p>
        ) : (
          <Select
            value={toClubId}
            onValueChange={setToClubId}
            disabled={!targets}
          >
            <SelectTrigger id="move-target">
              <SelectValue
                placeholder={targets ? "Pick a chapter" : "Loading chapters…"}
              />
            </SelectTrigger>
            <SelectContent>
              {(targets ?? []).map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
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
        <Button type="submit" disabled={saving || !toClubId}>
          {saving ? "Moving…" : "Move Volunteer"}
        </Button>
      </DialogFooter>
    </form>
  );
}
