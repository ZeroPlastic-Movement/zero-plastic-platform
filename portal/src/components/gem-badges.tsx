"use client";

import { useState } from "react";
import { GemIcon } from "lucide-react";
import { toast } from "sonner";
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
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api, errorMessage } from "@/lib/api";
import type { GemActivity, GemClaimDetails, GemClaimStatus } from "@/lib/types";

// Gem claim status tags and shared bits (chapter leader journey 8).

const STATUS: Record<GemClaimStatus, { label: string; tone: string }> = {
  WAITING: { label: "Waiting", tone: "amber" },
  APPROVED: { label: "Approved", tone: "brand" },
  REJECTED: { label: "Rejected", tone: "accent" },
};

export function GemStatusBadge({ status }: { status: GemClaimStatus }) {
  const s = STATUS[status];
  return <Badge data-tone={s.tone}>{s.label}</Badge>;
}

export const ACTIVITY_LABELS: Record<GemActivity, string> = {
  COLLECTING: "Collecting",
  QUIET: "Quiet",
  STOPPED: "Stopped",
  NONE: "No gems yet",
};

export const ACTIVITY_HINTS: Record<GemActivity, string> = {
  COLLECTING: "claim in the last 3 months",
  QUIET: "3 to 12 months",
  STOPPED: "over 1 year",
  NONE: "no claims",
};

export function GemCount({ gems }: { gems: number | null }) {
  if (gems === null) return <span className="text-muted-foreground">—</span>;
  return (
    <span className="inline-flex items-center gap-1 text-body-md-strong text-contrast">
      <GemIcon className="size-4 text-icon-brand" />
      {gems}
    </span>
  );
}

export function formatDay(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** 1 to 5 gems picker (design: slider that starts at 1). */
export function GemsSlider({
  value,
  onChange,
  id = "gems",
  max = 5,
}: {
  value: number;
  onChange: (n: number) => void;
  id?: string;
  /** The gem activity's value (older claims: 5). */
  max?: number;
}) {
  const ticks =
    max <= 10 ? Array.from({ length: max }, (_, i) => i + 1) : [1, max];
  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between">
        <Label htmlFor={id}>Gems to grant</Label>
        <span className="text-number-md text-contrast">{value}</span>
      </div>
      <input
        id={id}
        type="range"
        min={1}
        max={max}
        step={1}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-[var(--brand)]"
      />
      <div className="flex justify-between text-body-sm text-muted-foreground">
        {ticks.map((n) => (
          <span key={n}>{n}</span>
        ))}
      </div>
    </div>
  );
}

/** Edit gems on a granted claim, with a reason (Volunteer profile, Edit gems). */
export function EditGemsDialog({
  claim,
  onOpenChange,
  onDone,
}: {
  claim: {
    id: string;
    gems: number | null;
    title: string;
    maxGems?: number;
  } | null;
  onOpenChange: (o: boolean) => void;
  onDone: (c: GemClaimDetails) => void;
}) {
  return (
    <Dialog open={!!claim} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[480px]">
        {claim ? (
          <EditGemsForm
            key={claim.id}
            claim={claim}
            onCancel={() => onOpenChange(false)}
            onDone={onDone}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function EditGemsForm({
  claim,
  onCancel,
  onDone,
}: {
  claim: { id: string; gems: number | null; title: string; maxGems?: number };
  onCancel: () => void;
  onDone: (c: GemClaimDetails) => void;
}) {
  const [gems, setGems] = useState(claim.gems ?? 1);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const ready = gems !== claim.gems && reason.trim().length > 0;

  async function save() {
    setBusy(true);
    try {
      const res = await api<GemClaimDetails>(
        `/portal/gem-claims/${claim.id}/gems`,
        { method: "PUT", body: { gems, reason: reason.trim() } },
      );
      toast.success(`Gems changed to ${gems}`);
      onDone(res);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <DialogHeader>
        <DialogTitle className="text-heading-md">Edit gems</DialogTitle>
        <DialogDescription>
          {claim.title}. The Volunteer sees only the new number.
        </DialogDescription>
      </DialogHeader>
      <GemsSlider
        value={gems}
        onChange={setGems}
        id="edit-gems"
        max={claim.maxGems ?? 5}
      />
      <div className="space-y-2">
        <Label htmlFor="edit-gems-reason">Reason</Label>
        <Textarea
          id="edit-gems-reason"
          rows={3}
          maxLength={500}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button onClick={() => void save()} disabled={!ready || busy}>
          {busy ? "Saving…" : "Save gems"}
        </Button>
      </DialogFooter>
    </div>
  );
}
