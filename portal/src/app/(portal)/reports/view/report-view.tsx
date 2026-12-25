"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  CircleCheckIcon,
  ClockIcon,
  DownloadIcon,
  Share2Icon,
  StarIcon,
  FileTextIcon,
  InfoIcon,
  MessageSquarePlusIcon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Breadcrumb } from "@/components/breadcrumb";
import { FormError } from "@/components/form-error";
import { formatDateTime } from "@/components/project-badges";
import {
  ReportStatusBadge,
  SECTION_TITLES,
  formatLkr,
} from "@/components/report-badges";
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
import { Textarea } from "@/components/ui/textarea";
import { hostName, approverName } from "@/lib/access";
import { api, downloadFile, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { ReportPage, ReportSection } from "@/lib/types";
import {
  AttendanceMetrics,
  AttendanceTable,
  FeedbackList,
  Metric,
  Section,
  ApproverContext,
} from "../report-parts";

interface Draft {
  section: ReportSection;
  body: string;
}

export function ReportView() {
  const { user } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const projectId = params.get("projectId") ?? "";
  const [page, setPage] = useState<ReportPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [commenting, setCommenting] = useState(false);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [openSection, setOpenSection] = useState<ReportSection | null>(null);
  const [text, setText] = useState("");
  const [dialog, setDialog] = useState<null | "send-back" | "approve">(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    if (!projectId) {
      setError("This report link is incomplete.");
      return;
    }
    api<ReportPage>(`/portal/projects/${projectId}/report`)
      .then((res) => {
        // Leaders write drafts on the edit page; a sent-back report shows here first.
        if (res.canEdit && res.report?.status !== "NEEDS_CHANGES") {
          router.replace(`/reports/edit/?projectId=${projectId}`);
          return;
        }
        setPage(res);
      })
      .catch((e) => setError(errorMessage(e)));
  }, [projectId, router]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  if (error) {
    return (
      <div className="mx-auto max-w-[900px] space-y-6">
        <Breadcrumb parent="Reports" href="/reports/" />
        <FormError message={error} />
      </div>
    );
  }
  if (!page || !user) {
    return (
      <div className="mx-auto max-w-[900px] space-y-6">
        <Skeleton className="h-12 w-96" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }

  const r = page.report;
  const sent = r && r.status !== "DRAFT";
  const commentsFor = (s: ReportSection) =>
    page.comments.filter((c) => c.section === s);
  const pointsToRelease = page.attendance.volunteers
    .filter((v) => v.status === "ATTENDED" || v.status === "LEFT_EARLY")
    .reduce((s, v) => s + v.possiblePoints, 0);
  const earners = page.attendance.volunteers.filter(
    (v) =>
      (v.status === "ATTENDED" || v.status === "LEFT_EARLY") && v.minutes > 0,
  ).length;

  function addComment() {
    if (!openSection || !text.trim()) return;
    setDrafts([...drafts, { section: openSection, body: text.trim() }]);
    setText("");
    setOpenSection(null);
  }

  async function sendBack() {
    setBusy(true);
    try {
      const res = await api<ReportPage>(
        `/portal/projects/${projectId}/report/send-back`,
        { method: "POST", body: { comments: drafts, note: note.trim() } },
      );
      setPage(res);
      setDrafts([]);
      setNote("");
      setCommenting(false);
      setDialog(null);
      toast.success("Report sent back to the chapter");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function approve() {
    setBusy(true);
    try {
      const res = await api<ReportPage>(
        `/portal/projects/${projectId}/report/approve`,
        { method: "POST" },
      );
      setPage(res);
      setDialog(null);
      toast.success("Report approved. Points released to Volunteers.");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  /** Comment mode: each section gets Add comment; draft comments show inline. */
  function commentTools(s: ReportSection) {
    if (!commenting) return undefined;
    return (
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          setOpenSection(s);
          setText("");
        }}
      >
        <MessageSquarePlusIcon />
        Add comment
      </Button>
    );
  }

  function draftComments(s: ReportSection) {
    const list = drafts
      .map((d, i) => ({ ...d, i }))
      .filter((d) => d.section === s);
    return (
      <>
        {list.map((d) => (
          <div
            key={d.i}
            className="flex items-start justify-between gap-3 rounded-md border border-dashed border-error p-3"
          >
            <p className="text-body-md">
              <span className="font-semibold">Your comment:</span> {d.body}
            </p>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Delete comment"
              onClick={() => setDrafts(drafts.filter((_, j) => j !== d.i))}
            >
              <XIcon />
            </Button>
          </div>
        ))}
        {openSection === s ? (
          <div className="space-y-2">
            <Label htmlFor={`comment-${s}`}>
              Comment on {SECTION_TITLES[s].replace(/^\d+\. /, "")}
            </Label>
            <Textarea
              id={`comment-${s}`}
              value={text}
              onChange={(e) => setText(e.target.value)}
              autoFocus
            />
            <div className="flex gap-2">
              <Button size="sm" onClick={addComment} disabled={!text.trim()}>
                Add
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setOpenSection(null)}
              >
                Cancel
              </Button>
            </div>
          </div>
        ) : null}
      </>
    );
  }

  const leaderFix = page.report?.status === "NEEDS_CHANGES" && page.canEdit;
  const actions: React.ReactNode[] = [];
  if (page.canReview && !commenting) {
    actions.push(
      <Button key="nc" variant="outline" onClick={() => setCommenting(true)}>
        Needs changes
      </Button>,
      page.marks ? (
        <Button key="ok" asChild>
          <Link href={`/reports/marks/?projectId=${projectId}`}>
            Rate and approve
          </Link>
        </Button>
      ) : (
        <Button key="ok" onClick={() => setDialog("approve")}>
          Approve
        </Button>
      ),
    );
  }
  // Report approved (design: Report Review 9): Share summary and Download PDF.
  if (page.report?.status === "APPROVED") {
    const r = page.report;
    const c = page.attendance.counts;
    const summary = [
      `${page.project.title} · ${page.project.club?.name ?? "Zero Plastic Movement"}`,
      [
        r.plasticKg != null ? `${r.plasticKg} kg of plastic collected` : null,
        `${c.attended + c.leftEarly} Volunteers`,
        `${c.volunteerHours} volunteer hours`,
        r.peopleReached ? `${r.peopleReached} people reached` : null,
      ]
        .filter(Boolean)
        .join(" · "),
      r.highlights ?? "",
      "#ZeroPlastic",
    ]
      .filter(Boolean)
      .join("\n\n");
    if (page.marks) {
      actions.push(
        <Button key="marks" variant="outline" asChild>
          <Link href={`/reports/marks/?projectId=${projectId}`}>
            <StarIcon /> Marks
          </Link>
        </Button>,
      );
    }
    actions.push(
      <Button
        key="share"
        variant="outline"
        onClick={async () => {
          try {
            if (navigator.share)
              await navigator.share({
                title: page.project.title ?? "",
                text: summary,
              });
            else {
              await navigator.clipboard.writeText(summary);
              toast.success("Summary copied. Paste it into a post or message.");
            }
          } catch {
            // The share sheet was closed.
          }
        }}
      >
        <Share2Icon /> Share summary
      </Button>,
      <Button
        key="pdf"
        onClick={() =>
          downloadFile(
            `/portal/projects/${projectId}/report/pdf`,
            "project-report.pdf",
          ).catch((e) => toast.error(errorMessage(e)))
        }
      >
        <DownloadIcon /> Download PDF
      </Button>,
    );
  }
  if (leaderFix) {
    actions.push(
      <Button key="fix" asChild>
        <Link href={`/reports/edit/?projectId=${projectId}`}>Fix report</Link>
      </Button>,
    );
  }

  let banner: { tone: string; icon: React.ReactNode; text: string } | null =
    null;
  const day = (iso: string | null) =>
    iso
      ? new Date(iso).toLocaleDateString("en-GB", {
          day: "numeric",
          month: "short",
        })
      : "";
  if (!sent) {
    banner = {
      tone: page.overdue
        ? "bg-warning-light text-warning"
        : "bg-info-light text-info",
      icon: page.overdue ? (
        <TriangleAlertIcon className="size-5 shrink-0" />
      ) : (
        <ClockIcon className="size-5 shrink-0" />
      ),
      text: page.overdue
        ? `This report hasn't been sent yet. It was due on ${day(page.dueAt)}.`
        : `This report hasn't been sent yet. It's due by ${day(page.dueAt)}.`,
    };
  } else if (r?.status === "WAITING_FOR_REVIEW") {
    banner = {
      tone: "bg-info-light text-info",
      icon: <InfoIcon className="size-5 shrink-0" />,
      text: page.canReview
        ? `${page.resubmitted ? "Resubmitted after your comments. " : ""}Waiting for your review. Sent ${day(r.submittedAt)}.`
        : `With the ${approverName(page.project)} for review. Sent ${day(r.submittedAt)}. You can't change it while it's in review.`,
    };
  } else if (r?.status === "NEEDS_CHANGES") {
    banner = {
      tone: "bg-error-light text-error",
      icon: <TriangleAlertIcon className="size-5 shrink-0" />,
      text: `${leaderFix ? `The ${approverName(page.project)} asked for changes. Their comments are under each section.` : "Sent back. Waiting for the leader to fix it."}${r.sendBackNote ? ` Note: “${r.sendBackNote}”` : ""}`,
    };
  } else if (r?.status === "APPROVED") {
    banner = {
      tone: "bg-success-light text-success",
      icon: <CircleCheckIcon className="size-5 shrink-0" />,
      text: `Report approved on ${day(r.approvedAt)}. ${page.marks ? "Marks were given to the Volunteers who attended and to the committee." : "Points were released to the Volunteers who attended."}`,
    };
  }

  return (
    <ApproverContext.Provider value={approverName(page.project)}>
      <div className="mx-auto max-w-[900px] space-y-6 pb-24">
        <Breadcrumb
          parent="Reports"
          href="/reports/"
          current={page.project.title ?? "Report"}
        />
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <h1 className="text-display-md text-contrast">Project report</h1>
            <div className="flex flex-wrap items-center gap-3">
              <ReportStatusBadge status={page.status} />
              <Link
                href={`/projects/view/?id=${page.project.id}`}
                className="text-body-md text-link hover:underline"
              >
                {page.project.title}
              </Link>
              <span className="text-body-md">
                {hostName(page.project)} ·{" "}
                {formatDateTime(page.project.startAt)}
              </span>
            </div>
          </div>
          {actions.length ? (
            <div className="flex flex-wrap gap-3">{actions}</div>
          ) : null}
        </header>

        {banner ? (
          <div
            className={`flex gap-3 rounded-md p-4 ${banner.tone}`}
            role="status"
          >
            {banner.icon}
            <p className="text-body-md">{banner.text}</p>
          </div>
        ) : null}

        {commenting ? (
          <div className="rounded-md bg-info-light p-4 text-body-md text-info">
            Add a comment to each section that needs a change. You can&apos;t
            edit the numbers. Send back when you&apos;re done.
          </div>
        ) : null}

        {!sent || !r ? null : (
          <>
            <div className="grid gap-3 sm:grid-cols-4">
              <Metric
                label="Plastic collected"
                value={`${r.plasticKg ?? 0} kg`}
              />
              <Metric
                label="Volunteers attended"
                value={
                  page.attendance.counts.attended +
                  page.attendance.counts.leftEarly
                }
              />
              <Metric
                label="Volunteer hours"
                value={page.attendance.counts.volunteerHours}
              />
              <Metric label="People reached" value={r.peopleReached ?? 0} />
            </div>

            <Section
              section="ATTENDANCE"
              comments={commentsFor("ATTENDANCE")}
              action={commentTools("ATTENDANCE")}
            >
              <AttendanceMetrics counts={page.attendance.counts} />
              <AttendanceTable rows={page.attendance.volunteers} />
              {draftComments("ATTENDANCE")}
            </Section>

            <Section
              section="WASTE"
              comments={commentsFor("WASTE")}
              action={commentTools("WASTE")}
            >
              <div className="grid gap-3 sm:grid-cols-3">
                <Metric label="Plastic collected" value={`${r.plasticKg} kg`} />
                <Metric label="Bags" value={r.bags} />
                <Metric label="Sent to" value={r.wasteSentTo} />
              </div>
              {draftComments("WASTE")}
            </Section>

            <Section
              section="SPENDING"
              comments={commentsFor("SPENDING")}
              action={commentTools("SPENDING")}
            >
              {r.spending.length ? (
                <table className="w-full text-body-md">
                  <thead>
                    <tr className="text-left text-body-sm-strong text-contrast">
                      <th className="pb-2">Party</th>
                      <th className="pb-2">Spent</th>
                      <th className="pb-2">What they gave</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.spending.map((s, i) => (
                      <tr key={i} className="border-t">
                        <td className="py-2">{s.party}</td>
                        <td className="py-2">{formatLkr(s.amount)}</td>
                        <td className="py-2">{s.gave ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="text-body-md text-muted-foreground">
                  No spending recorded.
                </p>
              )}
              <p className="text-body-md-strong text-contrast">
                Total: {formatLkr(r.spendingTotal)}
              </p>
              {r.budgetFileUrl ? (
                <a
                  href={r.budgetFileUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 text-body-md text-link hover:underline"
                >
                  <FileTextIcon className="size-4" />
                  {r.budgetFileName ?? "Budget report"}
                </a>
              ) : null}
              {draftComments("SPENDING")}
            </Section>

            <Section
              section="AWARENESS"
              comments={commentsFor("AWARENESS")}
              action={commentTools("AWARENESS")}
            >
              <p className="text-body-md">
                People reached on the day:{" "}
                <span className="font-semibold">{r.peopleReached}</span>
              </p>
              {draftComments("AWARENESS")}
            </Section>

            <Section
              section="LINKS"
              comments={commentsFor("LINKS")}
              action={commentTools("LINKS")}
            >
              {(
                [
                  ["social", "Social media posts"],
                  ["blog", "Blog posts"],
                  ["press", "Press coverage"],
                ] as const
              ).map(([k, label]) =>
                r.links[k].length ? (
                  <div key={k}>
                    <p className="text-body-sm-strong text-contrast">{label}</p>
                    <ul className="mt-1 space-y-1">
                      {r.links[k].map((l) => (
                        <li key={l}>
                          <a
                            href={l.startsWith("http") ? l : `https://${l}`}
                            target="_blank"
                            rel="noreferrer"
                            className="text-body-md break-all text-link hover:underline"
                          >
                            {l}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null,
              )}
              {!r.links.social.length &&
              !r.links.blog.length &&
              !r.links.press.length ? (
                <p className="text-body-md text-muted-foreground">No links.</p>
              ) : null}
              {draftComments("LINKS")}
            </Section>

            <Section
              section="PHOTOS"
              comments={commentsFor("PHOTOS")}
              action={commentTools("PHOTOS")}
            >
              {r.photoUrls.length ? (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                  {r.photoUrls.map((url, i) => (
                    <a
                      key={url + i}
                      href={url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={url}
                        alt={`Photo ${i + 1}`}
                        className="aspect-square w-full rounded-md object-cover"
                      />
                    </a>
                  ))}
                </div>
              ) : (
                <p className="text-body-md text-muted-foreground">No photos.</p>
              )}
              {draftComments("PHOTOS")}
            </Section>

            <Section
              section="SUMMARY"
              comments={commentsFor("SUMMARY")}
              action={commentTools("SUMMARY")}
            >
              <div>
                <p className="text-body-sm-strong text-contrast">Highlights</p>
                <p className="mt-1 text-body-md whitespace-pre-line">
                  {r.highlights}
                </p>
              </div>
              {r.problems ? (
                <div>
                  <p className="text-body-sm-strong text-contrast">
                    Problems faced
                  </p>
                  <p className="mt-1 text-body-md whitespace-pre-line">
                    {r.problems}
                  </p>
                </div>
              ) : null}
              {draftComments("SUMMARY")}
            </Section>

            <Section
              section="FEEDBACK"
              comments={commentsFor("FEEDBACK")}
              action={commentTools("FEEDBACK")}
            >
              <FeedbackList
                projectId={projectId}
                feedback={page.feedback}
                canHighlight={false}
                onlyHighlighted={page.feedback.items.some((f) => f.highlighted)}
              />
              {draftComments("FEEDBACK")}
            </Section>

            {page.earlierComments.length ? (
              <section className="rounded-md border bg-card p-6">
                <h2 className="text-heading-sm text-contrast">
                  Earlier comments
                </h2>
                <ul className="mt-3 space-y-2">
                  {page.earlierComments.map((c) => (
                    <li key={c.id} className="text-body-md">
                      <span className="font-semibold">
                        {SECTION_TITLES[c.section]}:
                      </span>{" "}
                      {c.body}{" "}
                      <span className="text-body-sm text-muted-foreground">
                        (round {c.round})
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </>
        )}

        {commenting ? (
          <div className="fixed right-0 bottom-0 left-[260px] border-t bg-card px-8 py-4 shadow-lg">
            <div className="mx-auto flex max-w-[900px] items-center justify-between gap-3">
              <span className="text-body-md-strong text-contrast">
                {drafts.length} {drafts.length === 1 ? "comment" : "comments"}
              </span>
              <div className="flex gap-3">
                <Button
                  variant="outline"
                  onClick={() => {
                    setCommenting(false);
                    setDrafts([]);
                    setOpenSection(null);
                  }}
                >
                  Cancel
                </Button>
                <Button
                  onClick={() => setDialog("send-back")}
                  disabled={!drafts.length}
                >
                  Send back
                </Button>
              </div>
            </div>
          </div>
        ) : null}

        <Dialog
          open={dialog === "send-back"}
          onOpenChange={(o) => !o && setDialog(null)}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Send back to the chapter?</DialogTitle>
              <DialogDescription>
                The leader sees your comments under each section, fixes the
                report and sends it again.
              </DialogDescription>
            </DialogHeader>
            <ul className="space-y-2">
              {drafts.map((d, i) => (
                <li key={i} className="text-body-md">
                  <span className="font-semibold">
                    {SECTION_TITLES[d.section]}:
                  </span>{" "}
                  {d.body}
                </li>
              ))}
            </ul>
            <div className="space-y-2">
              <Label htmlFor="send-back-note">Overall note (Optional)</Label>
              <Textarea
                id="send-back-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => setDialog(null)}
                disabled={busy}
              >
                Cancel
              </Button>
              <Button onClick={() => void sendBack()} disabled={busy}>
                Send back
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog
          open={dialog === "approve"}
          onOpenChange={(o) => !o && setDialog(null)}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Approve this report?</DialogTitle>
              <DialogDescription>
                Points are released to the Volunteers who attended. This
                can&apos;t be undone.
              </DialogDescription>
            </DialogHeader>
            <div className="grid grid-cols-2 gap-3">
              <Metric
                label="Plastic collected"
                value={`${r?.plasticKg ?? 0} kg`}
              />
              <Metric
                label="Volunteer hours"
                value={page.attendance.counts.volunteerHours}
              />
              <Metric label="Volunteers getting points" value={earners} />
              <Metric label="Points released" value={pointsToRelease} />
            </div>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => setDialog(null)}
                disabled={busy}
              >
                Cancel
              </Button>
              <Button onClick={() => void approve()} disabled={busy}>
                Approve
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </ApproverContext.Provider>
  );
}
