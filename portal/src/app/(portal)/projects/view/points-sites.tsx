"use client";

import { useEffect, useState } from "react";
import { AwardIcon, MapIcon, MapPinnedIcon } from "lucide-react";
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
import { api, errorMessage } from "@/lib/api";
import { Checkbox } from "@/components/ui/checkbox";
import { usesMinuteMarks } from "@/lib/marks";
import type { District, PortalProject } from "@/lib/types";

function Row({
  icon: Icon,
  label,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex gap-3">
      <Icon className="mt-0.5 size-5 shrink-0 text-icon-subtle" />
      <div className="min-w-0 flex-1">
        <p className="text-body-sm text-muted-foreground">{label}</p>
        <div className="text-contrast">{children}</div>
      </div>
    </div>
  );
}

export function pointsText(p: PortalProject): string {
  if (usesMinuteMarks(p)) {
    if (p.extraMarks && p.durationMinutes && p.format !== "ONLINE")
      return `${p.durationMinutes + p.extraMarks} marks for the full time (${p.durationMinutes} + ${p.extraMarks} extra), plus committee ratings`;
    return "1 mark a minute, plus committee ratings";
  }
  if (p.fixedPoints != null) return `${p.fixedPoints} points each`;
  if (p.status === "PENDING_REVIEW" || p.status === "DRAFT") {
    return p.suggestedPoints != null
      ? `${p.suggestedPoints} points each (suggested)`
      : "10 points an hour";
  }
  return "10 points an hour";
}

/** Points and extra check-in points, for the project's side panel. */
export function PointsAndSites({
  project: p,
  canChange,
  canChangeDistricts = false,
  onChanged,
}: {
  project: PortalProject;
  canChange: boolean;
  /** National team: picks which District Directors help with a national project. */
  canChangeDistricts?: boolean;
  onChanged: (p: PortalProject) => void;
}) {
  const [open, setOpen] = useState(false);
  const [districtsOpen, setDistrictsOpen] = useState(false);
  const sites = p.sites ?? [];
  const approved = ["APPROVED", "LIVE", "COMPLETED"].includes(p.status);
  return (
    <>
      {p.isNational ? (
        <Row icon={MapIcon} label="District Directors helping">
          {(p.districts ?? []).map((d) => d.name).join(", ") || "None"}
          {canChangeDistricts ? (
            <button
              type="button"
              className="ml-2 text-body-sm text-link hover:underline"
              onClick={() => setDistrictsOpen(true)}
            >
              Change
            </button>
          ) : null}
        </Row>
      ) : null}
      {sites.length ? (
        <Row icon={MapPinnedIcon} label="More check-in points">
          <ul className="space-y-1">
            {sites.map((s) => (
              <li key={s.id}>
                <a
                  className="text-link hover:underline"
                  href={`https://www.google.com/maps?q=${s.latitude},${s.longitude}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {s.name}
                </a>
                <span className="text-body-sm text-muted-foreground">
                  {" "}
                  · {s.checkInRadiusM} m
                </span>
              </li>
            ))}
          </ul>
        </Row>
      ) : null}
      {p.separateCheckOut && p.checkOutPoint ? (
        <Row icon={MapPinnedIcon} label="Check-out at the finish (trail)">
          {p.checkOutPoint.latitude !== null &&
          p.checkOutPoint.longitude !== null ? (
            <a
              className="text-link hover:underline"
              href={`https://www.google.com/maps?q=${p.checkOutPoint.latitude},${p.checkOutPoint.longitude}`}
              target="_blank"
              rel="noreferrer"
            >
              {p.checkOutPoint.name ?? "Finish point"}
            </a>
          ) : (
            (p.checkOutPoint.name ?? "Not set yet")
          )}
          {p.checkOutPoint.radiusM ? (
            <span className="text-body-sm text-muted-foreground">
              {" "}
              · {p.checkOutPoint.radiusM} m
            </span>
          ) : null}
        </Row>
      ) : null}
      <Row icon={AwardIcon} label="Points">
        {pointsText(p)}
        {canChange && approved && !usesMinuteMarks(p) ? (
          <button
            type="button"
            className="ml-2 text-body-sm text-link hover:underline"
            onClick={() => setOpen(true)}
          >
            Change
          </button>
        ) : null}
      </Row>
      <Dialog open={districtsOpen} onOpenChange={setDistrictsOpen}>
        <DialogContent>
          {districtsOpen ? (
            <DistrictsForm
              project={p}
              onCancel={() => setDistrictsOpen(false)}
              onSaved={(res) => {
                onChanged(res);
                setDistrictsOpen(false);
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>
      <PointsDialog
        open={open}
        onOpenChange={setOpen}
        title="Change the points"
        initial={p.fixedPoints ?? null}
        confirm="Save points"
        onSave={async (fixedPoints) => {
          const res = await api<PortalProject>(
            `/portal/projects/${p.id}/points`,
            { method: "PUT", body: { fixedPoints } },
          );
          toast.success("Points saved");
          onChanged(res);
        }}
      />
    </>
  );
}

/** The District Director picks the points while approving (or changes them later). */
export function PointsDialog({
  open,
  onOpenChange,
  title,
  description,
  initial,
  confirm,
  onSave,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  description?: string;
  initial: number | null;
  confirm: string;
  onSave: (fixedPoints: number | null) => Promise<void>;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {open ? (
          <PointsForm
            title={title}
            description={description}
            initial={initial}
            confirm={confirm}
            onCancel={() => onOpenChange(false)}
            onSave={async (v) => {
              await onSave(v);
              onOpenChange(false);
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function PointsForm({
  title,
  description,
  initial,
  confirm,
  onCancel,
  onSave,
}: {
  title: string;
  description?: string;
  initial: number | null;
  confirm: string;
  onCancel: () => void;
  onSave: (fixedPoints: number | null) => Promise<void>;
}) {
  const [hourly, setHourly] = useState(initial === null);
  const [value, setValue] = useState(initial?.toString() ?? "");
  const [busy, setBusy] = useState(false);
  const n = Number(value);
  const valid = hourly || (Number.isInteger(n) && n >= 1 && n <= 10000);

  async function save() {
    setBusy(true);
    try {
      await onSave(hourly ? null : n);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        {description ? (
          <DialogDescription>{description}</DialogDescription>
        ) : null}
      </DialogHeader>
      <div className="space-y-3">
        <label className="flex items-center gap-2 text-body-md">
          <input
            type="radio"
            name="points-kind"
            checked={hourly}
            onChange={() => setHourly(true)}
            className="accent-[var(--brand)]"
          />
          10 points an hour attended
        </label>
        <label className="flex items-center gap-2 text-body-md">
          <input
            type="radio"
            name="points-kind"
            checked={!hourly}
            onChange={() => setHourly(false)}
            className="accent-[var(--brand)]"
          />
          A set number of points for each Volunteer who attends
        </label>
        {!hourly ? (
          <div className="space-y-2 pl-6">
            <Label htmlFor="fixed-points">Points each</Label>
            <Input
              id="fixed-points"
              type="number"
              min={1}
              max={10000}
              className="w-32"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              aria-invalid={!valid}
            />
          </div>
        ) : null}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button disabled={!valid || busy} onClick={() => void save()}>
          {confirm}
        </Button>
      </DialogFooter>
    </>
  );
}

function DistrictsForm({
  project,
  onCancel,
  onSaved,
}: {
  project: PortalProject;
  onCancel: () => void;
  onSaved: (p: PortalProject) => void;
}) {
  const [all, setAll] = useState<District[] | null>(null);
  const [picked, setPicked] = useState<string[]>(
    (project.districts ?? []).map((d) => d.id),
  );
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<District[]>("/portal/districts")
      .then(setAll)
      .catch(() => setAll([]));
  }, []);

  async function save() {
    setBusy(true);
    try {
      const res = await api<PortalProject>(
        `/portal/projects/${project.id}/districts`,
        { method: "PUT", body: { districtIds: picked } },
      );
      toast.success("Districts saved");
      onSaved(res);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Districts for this national project</DialogTitle>
        <DialogDescription>
          Optional. Their District Directors see the project and help on the
          ground. The national team approves the project and its report, and
          Volunteers in every district can join.
        </DialogDescription>
      </DialogHeader>
      <div className="grid max-h-[50vh] gap-2 overflow-y-auto sm:grid-cols-2">
        {(all ?? []).map((d) => (
          <label
            key={d.id}
            className="flex items-center gap-2 rounded-sm border px-3 py-2 text-body-md"
          >
            <Checkbox
              checked={picked.includes(d.id)}
              onCheckedChange={(v) =>
                setPicked((p) =>
                  v === true ? [...p, d.id] : p.filter((x) => x !== d.id),
                )
              }
            />
            {d.name}
          </label>
        ))}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button disabled={busy} onClick={() => void save()}>
          Save districts
        </Button>
      </DialogFooter>
    </>
  );
}
