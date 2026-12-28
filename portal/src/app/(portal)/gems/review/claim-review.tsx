"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  CalendarIcon,
  InfoIcon,
  MapPinIcon,
  PencilIcon,
  RotateCcwIcon,
} from "lucide-react";
import { Breadcrumb } from "@/components/breadcrumb";
import { FormError } from "@/components/form-error";
import {
  EditGemsDialog,
  GemCount,
  GemStatusBadge,
  GemsSlider,
  formatDay,
} from "@/components/gem-badges";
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
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { VolunteerAvatar } from "@/components/volunteer-badges";
import { api, errorMessage } from "@/lib/api";
import type { GemClaimDetails, GemRejectReason } from "@/lib/types";

// Review claim (chapter leader journey 8, screens 3 to 7).

const REJECT_REASONS: Record<GemRejectReason, { label: string; hint: string }> =
  {
    PHOTOS_DONT_SHOW_ACT: {
      label: "Photos don’t show the act",
      hint: "The Volunteer can resubmit",
    },
    ALREADY_CLAIMED: { label: "Already claimed before", hint: "Final" },
    NOT_KINDNESS: { label: "Not an act of kindness", hint: "Final" },
    OTHER: {
      label: "Other",
      hint: "Type the reason. The Volunteer can resubmit",
    },
  };

/** The Gems page the claim belongs to; without a club it is the head office's. */
const gemsHref = (c: GemClaimDetails) =>
  `/gems/?clubId=${c.clubId ?? "NO_CLUB"}`;

export function ClaimReview() {
  const router = useRouter();
  const params = useSearchParams();
  const id = params.get("id") ?? "";
  const [c, setC] = useState<GemClaimDetails | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [gems, setGems] = useState(1);
  const [busy, setBusy] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [editing, setEditing] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!id) {
      setError("This claim link is incomplete.");
      return;
    }
    setC(null);
    setGems(1);
    api<GemClaimDetails>(`/portal/gem-claims/${id}`)
      .then((res) => {
        setC(res);
        // Start at the activity's full value; the leader can give fewer.
        setGems(res.maxGems ?? 1);
        setError(null);
      })
      .catch((err) => setError(errorMessage(err)));
  }, [id]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(load, [load]);

  const listHref = c ? gemsHref(c) : "/gems/";

  /** After a review: toast with Undo, then open the next claim (design: Approved, next claim). */
  function afterReview(res: GemClaimDetails, message: string) {
    toast.success(message, {
      duration: 8000,
      action: {
        label: "Undo",
        onClick: () => {
          api<GemClaimDetails>(`/portal/gem-claims/${res.id}/undo`, {
            method: "POST",
          })
            .then(() => {
              toast.success("Review undone");
              router.push(`/gems/review/?id=${res.id}`);
            })
            .catch((err) => toast.error(errorMessage(err)));
        },
      },
    });
    if (res.nextWaitingId) router.push(`/gems/review/?id=${res.nextWaitingId}`);
    else {
      toast.message("That was the last claim waiting");
      router.push(gemsHref(res));
    }
  }

  async function approve() {
    if (!c) return;
    setBusy(true);
    try {
      const res = await api<GemClaimDetails>(
        `/portal/gem-claims/${c.id}/approve`,
        { method: "POST", body: { gems } },
      );
      afterReview(res, `${gems} ${gems === 1 ? "gem" : "gems"} granted`);
    } catch (err) {
      toast.error(errorMessage(err));
      load();
    } finally {
      setBusy(false);
    }
  }

  async function reject(reason: GemRejectReason, note: string) {
    if (!c) return;
    setBusy(true);
    try {
      const res = await api<GemClaimDetails>(
        `/portal/gem-claims/${c.id}/reject`,
        { method: "POST", body: { reason, note } },
      );
      setRejecting(false);
      afterReview(res, "Claim rejected");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function undo() {
    if (!c) return;
    setBusy(true);
    try {
      setC(
        await api<GemClaimDetails>(`/portal/gem-claims/${c.id}/undo`, {
          method: "POST",
        }),
      );
      toast.success("Review undone");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (error) {
    return (
      <div className="mx-auto max-w-[1100px] space-y-6">
        <Breadcrumb parent="Gems" href={listHref} />
        <FormError message={error} />
      </div>
    );
  }
  if (!c) {
    return (
      <div className="mx-auto max-w-[1100px] space-y-6">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }

  const profileHref = c.volunteer.membershipId
    ? `/volunteers/view/?clubId=${c.clubId}&id=${c.volunteer.membershipId}&tab=gems`
    : c.clubId
      ? null
      : `/volunteers/view/?user=${c.volunteer.userId}&tab=gems`;

  return (
    <div className="mx-auto max-w-[1100px] space-y-6">
      <Breadcrumb parent="Gems" href={listHref} current={c.title} />

      <header className="flex flex-wrap items-center gap-3">
        <h1 className="text-display-md text-contrast">{c.title}</h1>
        <GemStatusBadge status={c.status} />
      </header>
      {c.activity ? (
        <p className="text-body-md text-muted-foreground">
          Gem activity: {c.activity.name} (up to {c.activity.maxGems} gems)
        </p>
      ) : null}

      {c.earlier ? (
        <div
          className="flex gap-3 rounded-md bg-info-light p-4 text-info"
          role="status"
        >
          <InfoIcon className="size-5 shrink-0" />
          <p className="text-body-md">
            Resubmitted. The earlier claim was rejected on{" "}
            {formatDay(c.earlier.reviewedAt)}: {c.earlier.rejectReasonLabel}
            {c.earlier.rejectNote ? ` (${c.earlier.rejectNote})` : ""}.
          </p>
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <section className="space-y-6 rounded-md border bg-card p-6">
          <div className="flex flex-wrap gap-x-6 gap-y-2 text-body-md">
            <span className="inline-flex items-center gap-2">
              <CalendarIcon className="size-4 text-icon-subtle" />
              {formatDay(c.happenedOn)}
            </span>
            {c.locationName ? (
              <span className="inline-flex items-center gap-2">
                <MapPinIcon className="size-4 text-icon-subtle" />
                {c.locationName}
              </span>
            ) : null}
            <span className="text-muted-foreground">
              Sent {formatDay(c.createdAt)}
            </span>
          </div>
          <div>
            <h2 className="text-label-section text-contrast">What they did</h2>
            <p className="mt-2 whitespace-pre-wrap text-body-md text-contrast">
              {c.description}
            </p>
          </div>
          <div>
            <h2 className="text-label-section text-contrast">
              Photos ({c.photoUrls.length})
            </h2>
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
              {c.photoUrls.map((url, i) => (
                <button
                  key={`${url}-${i}`}
                  type="button"
                  onClick={() => setPhoto(url)}
                  className="aspect-[4/3] overflow-hidden rounded-sm border bg-muted"
                  aria-label={`Open photo ${i + 1}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={url} alt="" className="size-full object-cover" />
                </button>
              ))}
            </div>
          </div>
          {c.edits.length ? (
            <div>
              <h2 className="text-label-section text-contrast">Gem changes</h2>
              <ul className="mt-2 space-y-1 text-body-sm">
                {c.edits.map((e, i) => (
                  <li key={i}>
                    {formatDay(e.at)}: {e.oldGems} to {e.newGems} by{" "}
                    {e.by ?? "a leader"}. {e.reason}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>

        <aside className="h-fit space-y-4">
          <div className="space-y-3 rounded-md border bg-card p-4">
            <div className="flex items-center gap-3">
              <VolunteerAvatar
                name={c.volunteer.name}
                photoUrl={c.volunteer.photoUrl}
                verified={c.volunteer.verified}
                size={44}
              />
              <div className="min-w-0">
                <p className="truncate text-body-md-strong text-contrast">
                  {c.volunteer.name}
                </p>
                <p className="text-body-sm">
                  {c.clubId ? "" : "No club · "}
                  {c.volunteer.totalGems} gems so far
                </p>
              </div>
            </div>
            {profileHref ? (
              <Link
                href={profileHref}
                className="text-body-sm-strong text-link hover:underline"
              >
                View profile
              </Link>
            ) : null}
          </div>

          {c.canReview ? (
            <div className="space-y-5 rounded-md border bg-card p-4">
              <GemsSlider
                value={gems}
                onChange={setGems}
                max={c.maxGems ?? 5}
              />
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  className="flex-1"
                  onClick={() => setRejecting(true)}
                  disabled={busy}
                >
                  Reject
                </Button>
                <Button
                  className="flex-1"
                  onClick={() => void approve()}
                  disabled={busy}
                >
                  {busy ? "Saving…" : "Approve"}
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-3 rounded-md border bg-card p-4">
              {c.status === "APPROVED" ? (
                <div className="flex items-center justify-between">
                  <span className="text-body-md">Gems granted</span>
                  <GemCount gems={c.gems} />
                </div>
              ) : null}
              {c.status === "REJECTED" ? (
                <p className="text-body-md">
                  Rejected: {c.rejectReasonLabel}
                  {c.rejectNote ? `. ${c.rejectNote}` : ""}
                  {c.canResubmit ? " The Volunteer can resubmit." : ""}
                </p>
              ) : null}
              {c.status === "WAITING" ? (
                <p className="text-body-md">
                  {c.clubId
                    ? "Waiting for the chapter's leaders to review."
                    : "Waiting for the head office to review."}
                </p>
              ) : null}
              {c.reviewedAt ? (
                <p className="text-body-sm text-muted-foreground">
                  Reviewed {formatDay(c.reviewedAt)}
                  {c.reviewedBy ? ` by ${c.reviewedBy}` : ""}
                </p>
              ) : null}
              {c.canEditGems ? (
                <Button
                  variant="outline"
                  className="w-full"
                  onClick={() => setEditing(true)}
                >
                  <PencilIcon />
                  Edit gems
                </Button>
              ) : null}
              {c.canUndo ? (
                <Button
                  variant="outline"
                  className="w-full"
                  onClick={() => void undo()}
                  disabled={busy}
                >
                  <RotateCcwIcon />
                  Undo review
                </Button>
              ) : null}
              {c.nextWaitingId ? (
                <Button asChild className="w-full">
                  <Link href={`/gems/review/?id=${c.nextWaitingId}`}>
                    Next claim
                  </Link>
                </Button>
              ) : null}
            </div>
          )}
        </aside>
      </div>

      <RejectDialog
        open={rejecting}
        onOpenChange={setRejecting}
        busy={busy}
        onConfirm={(r, n) => void reject(r, n)}
      />
      <EditGemsDialog
        claim={editing ? c : null}
        onOpenChange={(o) => !o && setEditing(false)}
        onDone={(res) => {
          setEditing(false);
          setC(res);
        }}
      />
      <Dialog open={!!photo} onOpenChange={(o) => !o && setPhoto(null)}>
        <DialogContent className="sm:max-w-[900px]">
          <DialogHeader>
            <DialogTitle className="sr-only">Photo</DialogTitle>
          </DialogHeader>
          {photo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={photo}
              alt=""
              className="max-h-[75vh] w-full object-contain"
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function RejectDialog({
  open,
  onOpenChange,
  busy,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  busy: boolean;
  onConfirm: (reason: GemRejectReason, note: string) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[520px]">
        {open ? (
          <RejectForm
            busy={busy}
            onCancel={() => onOpenChange(false)}
            onConfirm={onConfirm}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function RejectForm({
  busy,
  onCancel,
  onConfirm,
}: {
  busy: boolean;
  onCancel: () => void;
  onConfirm: (reason: GemRejectReason, note: string) => void;
}) {
  const [reason, setReason] = useState<GemRejectReason | "">("");
  const [note, setNote] = useState("");
  const ready = reason !== "" && (reason !== "OTHER" || note.trim().length > 0);
  return (
    <div className="space-y-6">
      <DialogHeader>
        <DialogTitle className="text-heading-md">
          Reject this claim?
        </DialogTitle>
        <DialogDescription>
          The Volunteer sees the reason. Some reasons let them resubmit with
          better photos.
        </DialogDescription>
      </DialogHeader>
      <RadioGroup
        value={reason}
        onValueChange={(v) => setReason(v as GemRejectReason)}
      >
        {(
          Object.entries(REJECT_REASONS) as Array<
            [GemRejectReason, { label: string; hint: string }]
          >
        ).map(([value, r]) => (
          <label key={value} className="flex items-start gap-3">
            <RadioGroupItem value={value} className="mt-1" />
            <span>
              <span className="block text-body-md text-contrast">
                {r.label}
              </span>
              <span className="block text-body-sm text-muted-foreground">
                {r.hint}
              </span>
            </span>
          </label>
        ))}
      </RadioGroup>
      {reason ? (
        <div className="space-y-2">
          <Label htmlFor="reject-note">
            {reason === "OTHER" ? "Reason" : "Note (Optional)"}
          </Label>
          <Textarea
            id="reject-note"
            rows={3}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
      ) : null}
      <DialogFooter>
        <Button variant="outline" onClick={onCancel} disabled={busy}>
          Back
        </Button>
        <Button
          variant="destructive"
          disabled={!ready || busy}
          onClick={() => reason && onConfirm(reason, note.trim())}
        >
          {busy ? "Saving…" : "Reject claim"}
        </Button>
      </DialogFooter>
    </div>
  );
}
