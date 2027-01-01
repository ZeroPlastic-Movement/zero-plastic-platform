"use client";

import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { HistoryIcon, StarIcon } from "lucide-react";
import { toast } from "sonner";
import { Breadcrumb } from "@/components/breadcrumb";
import { FormError } from "@/components/form-error";
import { PageHeader } from "@/components/page-header";
import { formatDateTime, formatDuration } from "@/components/project-badges";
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
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { VolunteerAvatar } from "@/components/volunteer-badges";
import { hostName } from "@/lib/access";
import { api, errorMessage } from "@/lib/api";
import { STAR_WORDS, fmtMarks, signedMarks } from "@/lib/marks";
import type { MarksEvent, ReportMarks, ReportPage } from "@/lib/types";
import { cn } from "@/lib/utils";

type Ratings = Record<string, number>;
type Member = ReportMarks["committee"][number];

const ratingsOf = (marks: ReportMarks): Ratings =>
  Object.fromEntries(
    marks.committee.flatMap((c) => (c.rating ? [[c.userId, c.rating]] : [])),
  );

export function MarksPage() {
  const projectId = useSearchParams().get("projectId") ?? "";
  const [page, setPage] = useState<ReportPage | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!projectId) {
      setError("This link is incomplete.");
      return;
    }
    api<ReportPage>(`/portal/projects/${projectId}/report`)
      .then(setPage)
      .catch((e) => setError(errorMessage(e)));
  }, [projectId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  if (error) {
    return (
      <div className="mx-auto max-w-[1000px] space-y-6">
        <Breadcrumb parent="Reports" href="/reports/" />
        <FormError message={error} />
      </div>
    );
  }
  if (!page) {
    return (
      <div className="mx-auto max-w-[1000px] space-y-6">
        <Skeleton className="h-12 w-96" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }

  const { project, marks } = page;
  const given = Boolean(marks?.confirmedAt);
  return (
    <div className="mx-auto max-w-[1000px] space-y-6">
      <Breadcrumb
        parent="Report"
        href={`/reports/view/?projectId=${projectId}`}
        current={project.title ?? "Marks"}
      />
      <PageHeader
        title={`${marks?.canRate ? "Give marks" : "Marks"}: ${project.title}`}
        description={[
          hostName(project),
          formatDateTime(project.startAt),
          project.durationMinutes
            ? formatDuration(project.durationMinutes)
            : null,
          project.format === "ONLINE" ? "online" : "in person",
        ]
          .filter(Boolean)
          .join(" · ")}
        actions={given ? <Badge data-tone="brand">Marks given</Badge> : null}
      />
      {!marks ? (
        <Notice>
          This project uses the earlier points rules, so there are no stars or
          committee ratings.
        </Notice>
      ) : given ? (
        <Given
          key={marks.history.length}
          projectId={projectId}
          marks={marks}
          onSaved={setPage}
        />
      ) : marks.canRate ? (
        <Rate projectId={projectId} marks={marks} onSaved={setPage} />
      ) : (
        <Notice>
          {marks.blocked ??
            "The marks show here once the report is approved. The reviewer rates the project and its committee."}
        </Notice>
      )}
    </div>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-md bg-info-light p-4 text-body-md text-info">
      {children}
    </p>
  );
}

function Stars({
  value,
  onPick,
  label,
  size = "size-5",
}: {
  value: number;
  onPick: (n: number) => void;
  label: string;
  size?: string;
}) {
  return (
    <div className="flex" role="radiogroup" aria-label={label}>
      {[1, 2, 3, 4, 5].map((i) => (
        <button
          key={i}
          type="button"
          role="radio"
          aria-checked={value === i}
          aria-label={`${i} of 5`}
          className="rounded-sm p-0.5"
          onClick={() => onPick(i)}
        >
          <StarIcon
            className={cn(
              size,
              i <= value ? "fill-primary text-primary" : "text-icon-subtle",
            )}
          />
        </button>
      ))}
    </div>
  );
}

/** Stars for the project and a rating for each committee Volunteer. */
function Rating({
  marks,
  stars,
  ratings,
  onStars,
  onRating,
}: {
  marks: ReportMarks;
  stars: number;
  ratings: Ratings;
  onStars: (n: number) => void;
  onRating: (userId: string, n: number) => void;
}) {
  const most = stars * marks.marksPerStar;
  return (
    <>
      <section className="rounded-md border bg-card p-6">
        <h2 className="text-heading-sm text-contrast">1. Rate the project</h2>
        <p className="mt-1 text-body-md">
          The stars set the most a committee Volunteer can get. Each star is{" "}
          {marks.marksPerStar} marks.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-3">
          <Stars
            label="Project stars"
            size="size-9"
            value={stars}
            onPick={onStars}
          />
          <p className="text-body-lg text-contrast">
            {stars ? (
              <>
                <b>
                  {stars} {stars === 1 ? "star" : "stars"}, {STAR_WORDS[stars]}
                </b>{" "}
                · up to <b>{most}</b> contribution marks each
              </>
            ) : (
              "Pick 1 to 5 stars"
            )}
          </p>
        </div>
      </section>
      <section className="rounded-md border bg-card p-6">
        <h2 className="text-heading-sm text-contrast">
          2. Rate each committee Volunteer
        </h2>
        {marks.committee.length ? (
          <>
            <p className="mt-1 text-body-md">
              How much did each person contribute? The marks are worked out for
              you.
            </p>
            <Table className="mt-4">
              <TableHeader>
                <TableRow>
                  <TableHead>Volunteer</TableHead>
                  <TableHead>Rating</TableHead>
                  <TableHead>Contribution</TableHead>
                  <TableHead className="text-right">Participation</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {marks.committee.map((m) => {
                  const rating = ratings[m.userId] ?? 0;
                  const c = contribution(marks, stars, rating);
                  return (
                    <TableRow key={m.userId}>
                      <TableCell>
                        <Person m={m} />
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Stars
                            label={`Rating for ${m.name}`}
                            value={rating}
                            onPick={(n) => onRating(m.userId, n)}
                          />
                          <span className="text-body-sm">
                            {rating ? `${rating}/5` : "Not rated"}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell>
                        {stars && rating ? (
                          <>
                            <b className="text-contrast">{fmtMarks(c)}</b>{" "}
                            <span className="text-body-sm text-muted-foreground">
                              = {most} × {rating}/5
                            </span>
                          </>
                        ) : (
                          "—"
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        {m.participation ? (
                          fmtMarks(m.participation)
                        ) : (
                          <span className="text-body-sm text-muted-foreground">
                            0, not there
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-right text-body-md-strong text-contrast">
                        {fmtMarks(m.participation + c)}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </>
        ) : (
          <p className="mt-1 text-body-md">
            This project has no organizing committee in the portal, so nobody
            gets contribution marks. If Volunteers organized it, send the
            report back and ask the club to add them to the committee first.
          </p>
        )}
      </section>
    </>
  );
}

function contribution(marks: ReportMarks, stars: number, rating: number) {
  return (stars * marks.marksPerStar * rating) / marks.maxStars;
}

function Person({ m }: { m: Member }) {
  return (
    <div className="flex items-center gap-3">
      <VolunteerAvatar
        name={m.name}
        photoUrl={m.imageUrl}
        verified={m.verified}
        size={36}
      />
      <div>
        <p className="text-body-md-strong text-contrast">{m.name}</p>
        <p className="text-body-sm text-muted-foreground">{m.title}</p>
      </div>
    </div>
  );
}

function Rate({
  projectId,
  marks,
  onSaved,
}: {
  projectId: string;
  marks: ReportMarks;
  onSaved: (p: ReportPage) => void;
}) {
  const [stars, setStars] = useState(marks.stars ?? 0);
  const [ratings, setRatings] = useState<Ratings>(() => ratingsOf(marks));
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const team = marks.committee;
  const left = team.filter((m) => !ratings[m.userId]).length;
  const ready = stars > 0 && left === 0;
  const body = {
    ...(stars ? { stars } : {}),
    ratings: team.flatMap((m) =>
      ratings[m.userId]
        ? [{ userId: m.userId, rating: ratings[m.userId] }]
        : [],
    ),
  };
  const given = team.reduce(
    (s, m) => s + contribution(marks, stars, ratings[m.userId] ?? 0),
    0,
  );
  const people = new Set([
    ...marks.participation.userIds,
    ...team.map((m) => m.userId),
  ]).size;

  async function send(path: string, method: "PUT" | "POST", done: string) {
    setBusy(true);
    try {
      const res = await api<ReportPage>(
        `/portal/projects/${projectId}/report/${path}`,
        { method, body },
      );
      toast.success(done);
      setOpen(false);
      onSaved(res);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Rating
        marks={marks}
        stars={stars}
        ratings={ratings}
        onStars={setStars}
        onRating={(id, n) => setRatings({ ...ratings, [id]: n })}
      />
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border bg-card px-6 py-4">
        <p className="text-body-md">
          {!stars
            ? "Pick the project stars first."
            : left
              ? `${left} committee ${left === 1 ? "Volunteer" : "Volunteers"} still to rate.`
              : `Contribution marks: ${fmtMarks(given)} for ${team.length} committee ${team.length === 1 ? "Volunteer" : "Volunteers"}.`}
        </p>
        <div className="flex gap-3">
          <Button
            variant="outline"
            disabled={busy}
            onClick={() =>
              void send("marks", "PUT", "Draft saved. No marks given yet.")
            }
          >
            Save draft
          </Button>
          <Button disabled={!ready || busy} onClick={() => setOpen(true)}>
            Check and confirm
          </Button>
        </div>
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[600px]">
          <DialogHeader>
            <DialogTitle>Approve the report and give these marks?</DialogTitle>
            <DialogDescription>
              {stars} {stars === 1 ? "star" : "stars"}. {people}{" "}
              {people === 1 ? "Volunteer gets" : "Volunteers get"} marks now
              and a message in the app.
            </DialogDescription>
          </DialogHeader>
          <div className="divide-y rounded-md border">
            <Line
              title="Participation marks"
              text={`${marks.participation.volunteers} ${marks.participation.volunteers === 1 ? "Volunteer" : "Volunteers"}, ${fmtMarks(marks.participation.minutes / 60)} hours, 1 minute = 1 mark${marks.extraMarks ? `, and ${fmtMarks(marks.extraMarks)} extra marks for the full time` : ""}`}
              value={marks.participation.marks}
            />
            <Line
              title="Contribution marks"
              text={`${team.length} committee ${team.length === 1 ? "Volunteer" : "Volunteers"}, from your ratings`}
              value={given}
            />
            <Line
              title="Total"
              value={marks.participation.marks + given}
              strong
            />
          </div>
          <ul className="space-y-2 text-body-md">
            {team.map((m) => {
              const c = contribution(marks, stars, ratings[m.userId] ?? 0);
              return (
                <li key={m.userId} className="flex justify-between gap-4">
                  <span>{m.name}</span>
                  <span className="text-right">
                    {fmtMarks(m.participation)} participation + {fmtMarks(c)}{" "}
                    contribution ={" "}
                    <b className="text-contrast">
                      {fmtMarks(m.participation + c)}
                    </b>
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="rounded-md bg-warning-light p-3 text-body-sm text-warning">
            Marks are given only once for a project. A later correction needs a
            reason and stays in the history.
          </p>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setOpen(false)}
              disabled={busy}
            >
              Go back
            </Button>
            <Button
              disabled={busy}
              onClick={() =>
                void send("approve", "POST", "Report approved and marks given")
              }
            >
              Give marks
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Line({
  title,
  text,
  value,
  strong,
}: {
  title: string;
  text?: string;
  value: number;
  strong?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3">
      <div>
        <p className="text-body-md-strong text-contrast">{title}</p>
        {text ? (
          <p className="text-body-sm text-muted-foreground">{text}</p>
        ) : null}
      </div>
      <p
        className={cn(
          "text-contrast",
          strong ? "text-heading-lg" : "text-heading-sm",
        )}
      >
        {fmtMarks(value)}
      </p>
    </div>
  );
}

function Given({
  projectId,
  marks,
  onSaved,
}: {
  projectId: string;
  marks: ReportMarks;
  onSaved: (p: ReportPage) => void;
}) {
  const [correcting, setCorrecting] = useState(false);
  const contributionTotal = marks.committee.reduce(
    (s, m) => s + m.contribution,
    0,
  );
  const people = new Set([
    ...marks.participation.userIds,
    ...marks.committee.map((m) => m.userId),
  ]).size;

  if (correcting) {
    return (
      <Correct
        projectId={projectId}
        marks={marks}
        onCancel={() => setCorrecting(false)}
        onSaved={onSaved}
      />
    );
  }
  return (
    <>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {(
          [
            ["Project stars", `${marks.stars} of ${marks.maxStars}`],
            ["Participation marks", fmtMarks(marks.participation.marks)],
            ["Contribution marks", fmtMarks(contributionTotal)],
            ["Volunteers", String(people)],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="rounded-md border bg-card p-4">
            <p className="text-body-sm text-muted-foreground">{label}</p>
            <p className="mt-1 text-heading-lg text-contrast">{value}</p>
          </div>
        ))}
      </div>
      {marks.committee.length ? (
        <section className="rounded-md border bg-card p-6">
          <h2 className="text-heading-sm text-contrast">Committee</h2>
          <ul className="mt-2 divide-y">
            {marks.committee.map((m) => (
              <li
                key={m.userId}
                className="flex items-center justify-between gap-4 py-3"
              >
                <Person m={m} />
                <p className="text-right text-body-md">
                  {fmtMarks(m.participation)} participation +{" "}
                  {fmtMarks(m.contribution)} contribution ({m.rating}/5) ={" "}
                  <b className="text-contrast">
                    {fmtMarks(m.participation + m.contribution)}
                  </b>
                </p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <section className="rounded-md border bg-card p-6">
        <div className="flex items-center justify-between gap-4">
          <h2 className="flex items-center gap-2 text-heading-sm text-contrast">
            <HistoryIcon className="size-5" /> Marks history
          </h2>
          {marks.canCorrect ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setCorrecting(true)}
            >
              Correct the ratings
            </Button>
          ) : null}
        </div>
        <p className="mt-1 text-body-md">
          Nothing here can be edited or removed. A correction adds a new line.
        </p>
        {marks.blocked ? (
          <p className="mt-2 text-body-sm text-muted-foreground">
            {marks.blocked}
          </p>
        ) : null}
        <ul className="mt-4 divide-y">
          {marks.history.map((e) => (
            <HistoryRow key={e.type + e.at} e={e} />
          ))}
        </ul>
      </section>
    </>
  );
}

function HistoryRow({ e }: { e: MarksEvent }) {
  const d = e.data ?? {};
  let title = "Report sent";
  let text: string[] = ["The project report was sent for review."];
  if (e.type === "REPORT_APPROVED") {
    title = "Marks given";
    text = [
      `${d.stars} ${d.stars === 1 ? "star" : "stars"}. ${d.volunteers} ${d.volunteers === 1 ? "Volunteer" : "Volunteers"}: ${fmtMarks(d.participation ?? 0)} participation marks and ${fmtMarks(d.contribution ?? 0)} contribution marks.`,
    ];
  } else if (e.type === "MARKS_CORRECTED") {
    title = "Correction";
    text = [
      ...(d.starsFrom !== d.starsTo
        ? [`Project stars ${d.starsFrom} changed to ${d.starsTo}.`]
        : []),
      ...(d.changes ?? []).map(
        (c) =>
          `${c.name}: ${c.ratingFrom !== c.ratingTo ? `rating ${c.ratingFrom}/5 changed to ${c.ratingTo}/5, ` : ""}contribution ${fmtMarks(c.from)} to ${fmtMarks(c.to)}.`,
      ),
      `Reason: “${d.reason}”`,
    ];
  } else if (e.type === "SUSPENDED") {
    title = "Marks taken back";
    text = [`The project was suspended.${d.reason ? ` Reason: “${d.reason}”` : ""}`];
  } else if (e.type === "SUSPENSION_LIFTED") {
    title = "Marks returned";
    text = [`The suspension was lifted.${d.reason ? ` Reason: “${d.reason}”` : ""}`];
  }
  const sign =
    e.type === "REPORT_APPROVED" || e.type === "MARKS_CORRECTED"
      ? (d.points ?? 0)
      : 0;
  return (
    <li className="flex items-start justify-between gap-6 py-4">
      <div>
        <p className="text-body-md-strong text-contrast">{title}</p>
        {text.map((t) => (
          <p key={t} className="mt-1 text-body-md">
            {t}
          </p>
        ))}
        <p className="mt-1 text-body-sm text-muted-foreground">
          {[e.by, formatDateTime(e.at)].filter(Boolean).join(" · ")}
        </p>
      </div>
      {sign ? (
        <p className="shrink-0 text-heading-sm text-contrast">
          {signedMarks(sign)}
        </p>
      ) : null}
    </li>
  );
}

function Correct({
  projectId,
  marks,
  onCancel,
  onSaved,
}: {
  projectId: string;
  marks: ReportMarks;
  onCancel: () => void;
  onSaved: (p: ReportPage) => void;
}) {
  const [stars, setStars] = useState(marks.stars ?? 0);
  const [ratings, setRatings] = useState<Ratings>(() => ratingsOf(marks));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const change = marks.committee.reduce(
    (s, m) =>
      s + contribution(marks, stars, ratings[m.userId] ?? 0) - m.contribution,
    0,
  );
  const changed =
    stars !== marks.stars ||
    marks.committee.some((m) => ratings[m.userId] !== m.rating);

  async function save() {
    setBusy(true);
    try {
      const res = await api<ReportPage>(
        `/portal/projects/${projectId}/report/marks/correct`,
        {
          method: "POST",
          body: {
            stars,
            reason: reason.trim(),
            ratings: marks.committee.map((m) => ({
              userId: m.userId,
              rating: ratings[m.userId],
            })),
          },
        },
      );
      toast.success("Marks corrected. The Volunteers were told.");
      onSaved(res);
    } catch (e) {
      toast.error(errorMessage(e));
      setBusy(false);
    }
  }

  return (
    <>
      <Rating
        marks={marks}
        stars={stars}
        ratings={ratings}
        onStars={setStars}
        onRating={(id, n) => setRatings({ ...ratings, [id]: n })}
      />
      <section className="space-y-3 rounded-md border bg-card p-6">
        <Label htmlFor="correct-reason">Reason for the correction</Label>
        <Textarea
          id="correct-reason"
          value={reason}
          maxLength={500}
          onChange={(e) => setReason(e.target.value)}
          placeholder="e.g. Also ran the registration desk, missed in the report."
        />
        <p className="text-body-sm text-muted-foreground">
          At least 10 letters. The Volunteers whose marks change see it.
          Participation marks and marks from other projects stay as they are.
        </p>
      </section>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border bg-card px-6 py-4">
        <p className="text-body-md">
          {changed
            ? `Change in contribution marks: ${change ? signedMarks(change) : "none"}`
            : "Nothing changed yet."}
        </p>
        <div className="flex gap-3">
          <Button variant="outline" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          <Button
            onClick={() => void save()}
            disabled={!changed || reason.trim().length < 10 || busy}
          >
            Save correction
          </Button>
        </div>
      </div>
    </>
  );
}
