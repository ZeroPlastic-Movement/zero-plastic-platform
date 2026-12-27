"use client";

import { createContext, useContext, useState } from "react";
import { MessageSquareIcon, StarIcon } from "lucide-react";
import { toast } from "sonner";
import { SECTION_TITLES } from "@/components/report-badges";
import { ExternalBadge, VolunteerAvatar } from "@/components/volunteer-badges";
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
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { api, errorMessage } from "@/lib/api";
import type {
  ProjectVolunteerRow,
  ReportComment,
  ReportFeedback,
  ReportPage,
  ReportSection,
} from "@/lib/types";

/** Who approves this report: the District Director, or the national team for a national project. */
export const ApproverContext = createContext("District Director");

/** One numbered report section, with any reviewer comments on it. */
export function Section({
  section,
  comments = [],
  action,
  children,
}: {
  section: ReportSection;
  comments?: ReportComment[];
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  const approver = useContext(ApproverContext);
  return (
    <section
      id={`section-${section}`}
      className="space-y-4 rounded-md border bg-card p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-heading-sm text-contrast">
          {SECTION_TITLES[section]}
        </h2>
        {action}
      </div>
      {comments.map((c) => (
        <div
          key={c.id}
          className="flex gap-3 rounded-md bg-error-light p-3 text-error"
        >
          <MessageSquareIcon className="mt-0.5 size-4 shrink-0" />
          <p className="text-body-md">
            <span className="font-semibold">
              {approver === "national team" ? "National team" : approver}:
            </span>{" "}
            {c.body}
          </p>
        </div>
      ))}
      {children}
    </section>
  );
}

export function Metric({
  label,
  value,
}: {
  label: string;
  value: React.ReactNode;
}) {
  return (
    <div className="rounded-md border p-4">
      <p className="text-body-sm text-muted-foreground">{label}</p>
      <p className="mt-1 text-heading-md text-contrast">{value}</p>
    </div>
  );
}

export function AttendanceMetrics({
  counts,
}: {
  counts: ReportPage["attendance"]["counts"];
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-4">
      <Metric label="Attended" value={counts.attended + counts.leftEarly} />
      <Metric label="No-shows" value={counts.noShow} />
      <Metric label="Volunteer hours" value={counts.volunteerHours} />
      <Metric label="Turnout" value={`${counts.turnoutPercent}%`} />
    </div>
  );
}

const STATUS_LABEL: Record<string, { label: string; tone: string }> = {
  ATTENDED: { label: "Attended", tone: "brand" },
  LEFT_EARLY: { label: "Left early", tone: "amber" },
  NO_SHOW: { label: "No-show", tone: "accent" },
  // Trail: never checked out at the finish (fix it in the report).
  NO_CHECK_OUT: { label: "Didn't check out at finish", tone: "amber" },
  CANT_GO: { label: "Can't go", tone: "muted" },
};

function hours(minutes: number): string {
  if (!minutes) return "—";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** Attendance table in the report, with Fix attendance for leaders. */
export function AttendanceTable({
  rows,
  onFix,
}: {
  rows: ProjectVolunteerRow[];
  onFix?: (row: ProjectVolunteerRow) => void;
}) {
  const shown = rows.filter((r) => r.rsvp === "GOING" || r.attendance);
  if (!shown.length) {
    return (
      <p className="text-body-md text-muted-foreground">
        Nobody RSVP&apos;d to this project.
      </p>
    );
  }
  return (
    <div className="overflow-hidden rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="pl-4">Volunteer</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Hours</TableHead>
            <TableHead>Points</TableHead>
            {onFix ? <TableHead className="pr-4 text-right" /> : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {shown.map((r) => {
            const s = r.status ? STATUS_LABEL[r.status] : null;
            return (
              <TableRow key={r.userId}>
                <TableCell className="py-2 pl-4">
                  <div className="flex items-center gap-3">
                    <VolunteerAvatar
                      name={r.name}
                      photoUrl={r.imageUrl}
                      verified={r.verified}
                      size={32}
                    />
                    <span className="text-body-md-strong text-contrast">
                      {r.name}
                      {r.external ? (
                        <span className="block text-body-sm font-normal text-muted-foreground">
                          {r.club?.name ?? "No club"}
                        </span>
                      ) : null}
                    </span>
                    {r.external ? <ExternalBadge /> : null}
                  </div>
                </TableCell>
                <TableCell>
                  {s ? <Badge data-tone={s.tone}>{s.label}</Badge> : null}
                  {r.fix ? (
                    <p className="mt-1 text-body-sm text-muted-foreground">
                      Fixed: {r.fix.reason}
                    </p>
                  ) : null}
                </TableCell>
                <TableCell className="text-body-md">
                  {hours(r.minutes)}
                </TableCell>
                <TableCell className="text-body-md">
                  {r.possiblePoints || "—"}
                </TableCell>
                {onFix ? (
                  <TableCell className="pr-4 text-right">
                    <Button variant="link" size="sm" onClick={() => onFix(r)}>
                      Fix attendance
                    </Button>
                  </TableCell>
                ) : null}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

type FixStatus = "ATTENDED" | "LEFT_EARLY" | "NO_SHOW";

/** Fix attendance popup: needs a reason, since it changes the volunteer's points. */
export function FixAttendanceDialog({
  projectId,
  row,
  durationMinutes,
  stepMinutes = 15,
  onClose,
  onSaved,
}: {
  projectId: string;
  row: ProjectVolunteerRow | null;
  durationMinutes: number;
  stepMinutes?: number;
  onClose: () => void;
  onSaved: (page: ReportPage) => void;
}) {
  const approver = useContext(ApproverContext);
  const [status, setStatus] = useState<FixStatus>("ATTENDED");
  // Newer projects count each minute, so their time is typed in minutes; earlier ones in hours.
  const unit = stepMinutes === 1 ? 1 : 60;
  const [hoursValue, setHoursValue] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState<string | null>(null);

  // Reset the form each time a new volunteer is opened.
  if (row && key !== row.userId) {
    setKey(row.userId);
    const current = (row.fix?.status ?? row.status) as FixStatus | null;
    setStatus(
      current === "LEFT_EARLY" || current === "NO_SHOW" ? current : "ATTENDED",
    );
    setHoursValue(
      String((row.minutes || durationMinutes) / unit).replace(/\.0+$/, ""),
    );
    setReason("");
  }

  const minutes = Math.round(Number(hoursValue) * unit);
  const hoursOk =
    status === "NO_SHOW" ||
    (Number.isFinite(minutes) && minutes >= stepMinutes && minutes <= durationMinutes);
  const ready = reason.trim().length >= 3 && hoursOk;

  async function save() {
    if (!row) return;
    setBusy(true);
    try {
      const page = await api<ReportPage>(
        `/portal/projects/${projectId}/attendance/${row.userId}`,
        {
          method: "PUT",
          body: {
            status,
            ...(status === "NO_SHOW" ? {} : { minutes }),
            reason: reason.trim(),
          },
        },
      );
      toast.success(`Attendance fixed for ${row.name}`);
      onSaved(page);
      setKey(null);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={Boolean(row)}
      onOpenChange={(o) => {
        if (!o) {
          setKey(null);
          onClose();
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Fix attendance</DialogTitle>
          <DialogDescription>
            {row?.name}. This changes their points, so add a reason. The{" "}
            {approver} sees it.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <RadioGroup
            value={status}
            onValueChange={(v) => setStatus(v as FixStatus)}
          >
            {(
              [
                ["ATTENDED", "Attended"],
                ["LEFT_EARLY", "Left early"],
                ["NO_SHOW", "No-show"],
              ] as const
            ).map(([v, label]) => (
              <Label key={v} className="flex items-center gap-3 font-normal">
                <RadioGroupItem value={v} />
                {label}
              </Label>
            ))}
          </RadioGroup>
          {status !== "NO_SHOW" ? (
            <div className="space-y-2">
              <Label htmlFor="fix-hours">
                {unit === 1 ? "Minutes attended" : "Hours attended"}
              </Label>
              <Input
                id="fix-hours"
                type="number"
                min={stepMinutes / unit}
                step={stepMinutes / unit}
                max={durationMinutes / unit}
                value={hoursValue}
                onChange={(e) => setHoursValue(e.target.value)}
                className="w-32"
              />
              <p className="text-body-sm text-muted-foreground">
                {unit === 1
                  ? `Up to ${durationMinutes} minutes.`
                  : `Counted in ${stepMinutes}-minute steps, up to ${durationMinutes / 60} h.`}
              </p>
            </div>
          ) : null}
          <div className="space-y-2">
            <Label htmlFor="fix-reason">Reason</Label>
            <Textarea
              id="fix-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Her GPS failed, but I saw her there all morning."
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={!ready || busy}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function Stars({ rating }: { rating: number }) {
  return (
    <span className="inline-flex" aria-label={`${rating} out of 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <StarIcon
          key={n}
          className={`size-4 ${n <= rating ? "fill-warning text-warning" : "text-icon-subtle"}`}
        />
      ))}
    </span>
  );
}

/** Volunteer feedback from the app. Leaders highlight quotes for whoever approves the report. */
export function FeedbackList({
  projectId,
  feedback,
  canHighlight,
  onlyHighlighted = false,
}: {
  projectId: string;
  feedback: ReportPage["feedback"];
  canHighlight: boolean;
  onlyHighlighted?: boolean;
}) {
  const approver = useContext(ApproverContext);
  const [items, setItems] = useState<ReportFeedback[]>(feedback.items);
  const [showAll, setShowAll] = useState(!onlyHighlighted);
  if (!feedback.count) {
    return (
      <p className="text-body-md text-muted-foreground">
        No feedback from Volunteers yet. They can rate the project in the app
        after it ends.
      </p>
    );
  }

  async function toggle(f: ReportFeedback) {
    try {
      await api(`/portal/projects/${projectId}/feedback/${f.id}`, {
        method: "PUT",
        body: { highlighted: !f.highlighted },
      });
      setItems((list) =>
        list.map((x) =>
          x.id === f.id ? { ...x, highlighted: !f.highlighted } : x,
        ),
      );
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  const visible = showAll ? items : items.filter((f) => f.highlighted);
  const a = feedback.averages;
  const again = feedback.volunteerAgain;
  return (
    <div className="space-y-3">
      {a ? (
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {(
            [
              ["Overall", a.overall],
              ["Organisation", a.organisation],
              ["Safety", a.safety],
              ["Team leadership", a.leadership],
            ] as const
          ).map(([label, v]) => (
            <div
              key={label}
              className={`rounded-md border p-3 ${v !== null && v <= 2.5 ? "border-destructive" : ""}`}
            >
              <dt className="text-body-sm text-muted-foreground">{label}</dt>
              <dd className="text-number-md text-contrast">
                {v ?? "–"}
                <span className="text-body-sm text-muted-foreground"> / 5</span>
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      {again && again.yes + again.maybe + again.no > 0 ? (
        <p className="text-body-sm">
          Would volunteer again: {again.yes} yes, {again.maybe} maybe,{" "}
          {again.no} no.
          {feedback.concerns
            ? ` ${feedback.concerns} ${feedback.concerns === 1 ? "response has" : "responses have"} a score of 2 or less.`
            : ""}
        </p>
      ) : null}
      <p className="text-body-sm text-muted-foreground">
        From the app · {feedback.count}{" "}
        {feedback.count === 1 ? "response" : "responses"} · {feedback.average}{" "}
        average
        {canHighlight
          ? `. The ${approver} sees all feedback. Highlight what they should look at first.`
          : ""}
      </p>
      <ul className="space-y-2">
        {visible.map((f) => (
          <li
            key={f.id}
            className={`flex items-start justify-between gap-3 rounded-md border p-3 ${f.highlighted ? "border-primary bg-accent" : ""}`}
          >
            <div>
              <Stars rating={f.rating} />
              {f.organisation != null ? (
                <p className="mt-1 text-body-sm text-muted-foreground">
                  Organisation {f.organisation} · Safety {f.safety} · Team
                  leadership {f.leadership}
                  {f.volunteerAgain
                    ? ` · Again: ${f.volunteerAgain === "YES" ? "yes" : f.volunteerAgain === "MAYBE" ? "maybe" : "no"}`
                    : ""}
                </p>
              ) : null}
              {f.comment ? (
                <p className="mt-1 text-body-md">“{f.comment}”</p>
              ) : null}
              <p className="mt-1 text-body-sm text-muted-foreground">
                {f.name}
              </p>
            </div>
            {canHighlight ? (
              <Button
                variant={f.highlighted ? "default" : "outline"}
                size="sm"
                onClick={() => void toggle(f)}
              >
                {f.highlighted ? "Highlighted" : "Highlight"}
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      {!showAll && visible.length < items.length ? (
        <Button variant="link" size="sm" onClick={() => setShowAll(true)}>
          See all feedback
        </Button>
      ) : null}
    </div>
  );
}
