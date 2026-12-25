"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  FileTextIcon,
  ImagePlusIcon,
  PlusIcon,
  TriangleAlertIcon,
  UploadIcon,
  XIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Breadcrumb } from "@/components/breadcrumb";
import { FormError } from "@/components/form-error";
import { formatDateTime } from "@/components/project-badges";
import { ReportStatusBadge, formatLkr } from "@/components/report-badges";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { hostName, approverName } from "@/lib/access";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { uploadFile } from "@/lib/upload";
import type {
  ProjectVolunteerRow,
  ReportLinks,
  ReportPage,
  ReportSection,
} from "@/lib/types";
import {
  AttendanceMetrics,
  AttendanceTable,
  FeedbackList,
  FixAttendanceDialog,
  Section,
  ApproverContext,
} from "../report-parts";

const MAX_PHOTOS = 10;

interface Draft {
  plasticKg: string;
  bags: string;
  wasteSentTo: string;
  spending: Array<{ party: string; amount: string; gave: string }>;
  budgetFileUrl: string | null;
  budgetFileName: string | null;
  peopleReached: string;
  links: ReportLinks;
  photoUrls: string[];
  highlights: string;
  problems: string;
}

type Errors = Partial<Record<keyof Draft, string>>;

function fromPage(page: ReportPage): Draft {
  const r = page.report;
  const spending = r?.spending.length
    ? r.spending.map((s) => ({
        party: s.party,
        amount: String(s.amount),
        gave: s.gave ?? "",
      }))
    : // Club first, then the project's partners (design: Reports 6).
      [hostName(page.project), ...page.project.partners].map((party) => ({
        party,
        amount: "",
        gave: "",
      }));
  return {
    plasticKg: r?.plasticKg != null ? String(r.plasticKg) : "",
    bags: r?.bags != null ? String(r.bags) : "",
    wasteSentTo: r?.wasteSentTo ?? "",
    spending,
    budgetFileUrl: r?.budgetFileUrl ?? null,
    budgetFileName: r?.budgetFileName ?? null,
    peopleReached: r?.peopleReached != null ? String(r.peopleReached) : "",
    links: r?.links ?? { social: [], blog: [], press: [] },
    photoUrls: r?.photoUrls ?? [],
    highlights: r?.highlights ?? "",
    problems: r?.problems ?? "",
  };
}

function num(v: string): number | null {
  const t = v.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function toBody(d: Draft) {
  return {
    plasticKg: num(d.plasticKg),
    bags: num(d.bags),
    wasteSentTo: d.wasteSentTo.trim() || null,
    // Rows without a name or amount are left out.
    spending: d.spending
      .filter((s) => s.party.trim() && num(s.amount) !== null)
      .map((s) => ({
        party: s.party.trim(),
        amount: num(s.amount) ?? 0,
        ...(s.gave.trim() ? { gave: s.gave.trim() } : {}),
      })),
    budgetFileUrl: d.budgetFileUrl,
    budgetFileName: d.budgetFileName,
    peopleReached: num(d.peopleReached),
    links: {
      social: d.links.social.map((l) => l.trim()).filter(Boolean),
      blog: d.links.blog.map((l) => l.trim()).filter(Boolean),
      press: d.links.press.map((l) => l.trim()).filter(Boolean),
    },
    photoUrls: d.photoUrls,
    highlights: d.highlights.trim() || null,
    problems: d.problems.trim() || null,
  };
}

function validate(d: Draft): Errors {
  const e: Errors = {};
  if (num(d.plasticKg) === null)
    e.plasticKg = "Add how much plastic was collected";
  if (num(d.bags) === null) e.bags = "Add the number of bags";
  if (!d.wasteSentTo.trim()) e.wasteSentTo = "Say where the waste went";
  if (num(d.peopleReached) === null)
    e.peopleReached = "Add how many people you reached";
  if (!d.photoUrls.length) e.photoUrls = "Add at least one photo";
  if (!d.highlights.trim()) e.highlights = "Write the highlights";
  return e;
}

const ERROR_SECTION: Record<string, ReportSection> = {
  plasticKg: "WASTE",
  bags: "WASTE",
  wasteSentTo: "WASTE",
  peopleReached: "AWARENESS",
  photoUrls: "PHOTOS",
  highlights: "SUMMARY",
};

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return <p className="text-body-sm text-error">{message}</p>;
}

export function ReportEditor() {
  const { user } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const projectId = params.get("projectId") ?? "";
  const [page, setPage] = useState<ReportPage | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [fixRow, setFixRow] = useState<ProjectVolunteerRow | null>(null);
  const [uploading, setUploading] = useState<"photo" | "budget" | null>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const budgetInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!projectId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setLoadError("This report link is incomplete.");
      return;
    }
    api<ReportPage>(`/portal/projects/${projectId}/report`)
      .then((res) => {
        if (!res.canEdit) {
          router.replace(`/reports/view/?projectId=${projectId}`);
          return;
        }
        setPage(res);
        setDraft(fromPage(res));
      })
      .catch((e) => setLoadError(errorMessage(e)));
  }, [projectId, router]);

  if (loadError) {
    return (
      <div className="mx-auto max-w-[900px] space-y-6">
        <Breadcrumb parent="Reports" href="/reports/" />
        <FormError message={loadError} />
      </div>
    );
  }
  if (!page || !draft || !user) {
    return (
      <div className="mx-auto max-w-[900px] space-y-6">
        <Skeleton className="h-12 w-96" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }

  const set = (patch: Partial<Draft>) => {
    setDraft({ ...draft, ...patch });
    const cleared = { ...errors };
    for (const k of Object.keys(patch)) delete cleared[k as keyof Draft];
    setErrors(cleared);
  };
  const commentsFor = (s: ReportSection) =>
    page.comments.filter((c) => c.section === s);
  const sentBack = page.report?.status === "NEEDS_CHANGES";
  const total = draft.spending.reduce((s, r) => s + (num(r.amount) ?? 0), 0);

  async function save(quiet = false): Promise<ReportPage | null> {
    if (!draft) return null;
    setSaving(true);
    try {
      const res = await api<ReportPage>(
        `/portal/projects/${projectId}/report`,
        {
          method: "PUT",
          body: toBody(draft),
        },
      );
      setPage(res);
      if (!quiet) toast.success("Draft saved");
      return res;
    } catch (e) {
      toast.error(errorMessage(e));
      return null;
    } finally {
      setSaving(false);
    }
  }

  function trySubmit() {
    if (!draft) return;
    const e = validate(draft);
    setErrors(e);
    if (Object.keys(e).length) {
      const first = ERROR_SECTION[Object.keys(e)[0]];
      document
        .getElementById(`section-${first}`)
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    setConfirm(true);
  }

  async function submit() {
    setConfirm(false);
    const saved = await save(true);
    if (!saved) return;
    setSaving(true);
    try {
      await api(`/portal/projects/${projectId}/report/submit`, {
        method: "POST",
      });
      toast.success(`Report sent to the ${approverName(page!.project)}`);
      router.push(`/reports/view/?projectId=${projectId}`);
    } catch (e) {
      toast.error(errorMessage(e));
      setSaving(false);
    }
  }

  async function addPhotos(files: FileList | null) {
    if (!files?.length || !draft) return;
    const room = MAX_PHOTOS - draft.photoUrls.length;
    const picked = Array.from(files).slice(0, room);
    if (files.length > room)
      toast.error(`You can add up to ${MAX_PHOTOS} photos.`);
    setUploading("photo");
    const urls: string[] = [];
    for (const f of picked) {
      try {
        urls.push(await uploadFile("report-photos", f));
      } catch (e) {
        toast.error(errorMessage(e));
      }
    }
    setUploading(null);
    set({ photoUrls: [...draft.photoUrls, ...urls] });
  }

  async function addBudget(files: FileList | null) {
    const f = files?.[0];
    if (!f) return;
    setUploading("budget");
    try {
      const url = await uploadFile("report-files", f);
      set({ budgetFileUrl: url, budgetFileName: f.name });
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setUploading(null);
    }
  }

  const errorCount = Object.keys(errors).length;
  const saveButton = (
    <Button variant="outline" onClick={() => void save()} disabled={saving}>
      Save draft
    </Button>
  );

  return (
    <ApproverContext.Provider value={approverName(page.project)}>
      <div className="mx-auto max-w-[900px] space-y-6">
        <Breadcrumb
          parent="Back to project"
          href={`/projects/view/?id=${projectId}`}
          current="Report"
        />
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <h1 className="text-display-md text-contrast">
              {sentBack ? "Fix report" : "Add report"}
            </h1>
            <div className="flex flex-wrap items-center gap-3">
              <ReportStatusBadge status={page.status} />
              <span className="text-body-md">
                {page.project.title} · {formatDateTime(page.project.startAt)}
                {page.project.locationName
                  ? ` · ${page.project.locationName}`
                  : ""}
              </span>
            </div>
          </div>
          {saveButton}
        </header>

        {sentBack ? (
          <div
            className="flex gap-3 rounded-md bg-error-light p-4 text-error"
            role="status"
          >
            <TriangleAlertIcon className="size-5 shrink-0" />
            <p className="text-body-md">
              The {approverName(page.project)} asked for changes. Their comments
              are under each section.
              {page.report?.sendBackNote
                ? ` Note: “${page.report.sendBackNote}”`
                : ""}
            </p>
          </div>
        ) : (
          <div
            className={`flex gap-3 rounded-md p-4 ${page.overdue ? "bg-warning-light text-warning" : "bg-info-light text-info"}`}
            role="status"
          >
            <p className="text-body-md">
              {page.overdue
                ? `This report was due on ${new Date(page.dueAt ?? "").toLocaleDateString("en-GB", { day: "numeric", month: "short" })}. You can still send it.`
                : `Due by ${new Date(page.dueAt ?? "").toLocaleDateString("en-GB", { day: "numeric", month: "short" })}.`}{" "}
              Attendance and hours are already filled in from check-ins.
            </p>
          </div>
        )}

        {errorCount ? (
          <FormError
            message={`Fill in ${errorCount} ${errorCount === 1 ? "field" : "fields"} before you submit: ${Object.values(errors).join(", ").toLowerCase()}.`}
          />
        ) : null}

        <Section section="ATTENDANCE" comments={commentsFor("ATTENDANCE")}>
          <AttendanceMetrics counts={page.attendance.counts} />
          <p className="text-body-sm text-muted-foreground">
            Filled in from check-ins. Fix it if someone&apos;s GPS failed.
          </p>
          <AttendanceTable
            rows={page.attendance.volunteers}
            onFix={page.canFixAttendance ? setFixRow : undefined}
          />
        </Section>

        <Section section="WASTE" comments={commentsFor("WASTE")}>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="r-kg">Plastic collected (kg)</Label>
              <Input
                id="r-kg"
                type="number"
                min={0}
                step={0.1}
                value={draft.plasticKg}
                onChange={(e) => set({ plasticKg: e.target.value })}
                aria-invalid={Boolean(errors.plasticKg)}
              />
              <FieldError message={errors.plasticKg} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="r-bags">Number of bags</Label>
              <Input
                id="r-bags"
                type="number"
                min={0}
                value={draft.bags}
                onChange={(e) => set({ bags: e.target.value })}
                aria-invalid={Boolean(errors.bags)}
              />
              <FieldError message={errors.bags} />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="r-sent">Waste sent to</Label>
            <Input
              id="r-sent"
              value={draft.wasteSentTo}
              onChange={(e) => set({ wasteSentTo: e.target.value })}
              placeholder="e.g. Eco Spindles recycler"
              aria-invalid={Boolean(errors.wasteSentTo)}
            />
            <FieldError message={errors.wasteSentTo} />
          </div>
        </Section>

        <Section section="SPENDING" comments={commentsFor("SPENDING")}>
          <div className="space-y-2">
            <div className="grid grid-cols-[1fr_160px_1fr_40px] gap-3 text-body-sm-strong text-contrast">
              <span>Party</span>
              <span>Spent (LKR)</span>
              <span>What they gave (Optional)</span>
              <span />
            </div>
            {draft.spending.map((row, i) => (
              <div
                key={i}
                className="grid grid-cols-[1fr_160px_1fr_40px] items-center gap-3"
              >
                <Input
                  aria-label={`Party ${i + 1}`}
                  value={row.party}
                  onChange={(e) => {
                    const next = [...draft.spending];
                    next[i] = { ...row, party: e.target.value };
                    set({ spending: next });
                  }}
                />
                <Input
                  aria-label={`Spent ${i + 1}`}
                  type="number"
                  min={0}
                  value={row.amount}
                  onChange={(e) => {
                    const next = [...draft.spending];
                    next[i] = { ...row, amount: e.target.value };
                    set({ spending: next });
                  }}
                />
                <Input
                  aria-label={`What they gave ${i + 1}`}
                  value={row.gave}
                  onChange={(e) => {
                    const next = [...draft.spending];
                    next[i] = { ...row, gave: e.target.value };
                    set({ spending: next });
                  }}
                />
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove row ${i + 1}`}
                  onClick={() =>
                    set({ spending: draft.spending.filter((_, j) => j !== i) })
                  }
                >
                  <XIcon />
                </Button>
              </div>
            ))}
            <div className="flex items-center justify-between">
              <Button
                variant="link"
                size="sm"
                onClick={() =>
                  set({
                    spending: [
                      ...draft.spending,
                      { party: "", amount: "", gave: "" },
                    ],
                  })
                }
              >
                <PlusIcon />
                Add row
              </Button>
              <span className="text-body-md-strong text-contrast">
                Total: {formatLkr(total)}
              </span>
            </div>
            <p className="text-body-sm text-muted-foreground">
              Partners come from the project.
            </p>
          </div>
          <div className="space-y-2">
            <Label>Budget report (Optional)</Label>
            <div className="flex flex-wrap items-center gap-3">
              {draft.budgetFileUrl ? (
                <a
                  href={draft.budgetFileUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 text-body-md text-link hover:underline"
                >
                  <FileTextIcon className="size-4" />
                  {draft.budgetFileName ?? "Budget report"}
                </a>
              ) : null}
              <Button
                variant="outline"
                size="sm"
                onClick={() => budgetInput.current?.click()}
                disabled={uploading !== null}
              >
                <UploadIcon />
                {uploading === "budget"
                  ? "Uploading…"
                  : draft.budgetFileUrl
                    ? "Replace file"
                    : "Upload file"}
              </Button>
              {draft.budgetFileUrl ? (
                <Button
                  variant="link"
                  size="sm"
                  onClick={() =>
                    set({ budgetFileUrl: null, budgetFileName: null })
                  }
                >
                  Remove
                </Button>
              ) : null}
            </div>
            <p className="text-body-sm text-muted-foreground">
              Word, PDF or Excel, up to 5 MB.
            </p>
            <input
              ref={budgetInput}
              type="file"
              hidden
              data-testid="budget-input"
              accept=".pdf,.doc,.docx,.xls,.xlsx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={(e) => {
                void addBudget(e.target.files);
                e.target.value = "";
              }}
            />
          </div>
        </Section>

        <Section section="AWARENESS" comments={commentsFor("AWARENESS")}>
          <div className="max-w-xs space-y-2">
            <Label htmlFor="r-reached">People reached on the day</Label>
            <Input
              id="r-reached"
              type="number"
              min={0}
              value={draft.peopleReached}
              onChange={(e) => set({ peopleReached: e.target.value })}
              aria-invalid={Boolean(errors.peopleReached)}
            />
            <FieldError message={errors.peopleReached} />
          </div>
        </Section>

        <Section section="LINKS" comments={commentsFor("LINKS")}>
          <p className="text-body-sm text-muted-foreground">
            Share where people can read or watch about this project. All
            optional.
          </p>
          {(
            [
              ["social", "Social media posts"],
              ["blog", "Blog posts"],
              ["press", "Press coverage"],
            ] as const
          ).map(([key, label]) => (
            <div key={key} className="space-y-2">
              <Label>{label}</Label>
              {(draft.links[key].length ? draft.links[key] : [""]).map(
                (value, i) => (
                  <div key={i} className="flex gap-2">
                    <Input
                      aria-label={`${label} ${i + 1}`}
                      value={value}
                      placeholder="https://"
                      onChange={(e) => {
                        const list = draft.links[key].length
                          ? [...draft.links[key]]
                          : [""];
                        list[i] = e.target.value;
                        set({ links: { ...draft.links, [key]: list } });
                      }}
                    />
                    {draft.links[key].length > 1 ? (
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Remove ${label} ${i + 1}`}
                        onClick={() =>
                          set({
                            links: {
                              ...draft.links,
                              [key]: draft.links[key].filter((_, j) => j !== i),
                            },
                          })
                        }
                      >
                        <XIcon />
                      </Button>
                    ) : null}
                  </div>
                ),
              )}
              <Button
                variant="link"
                size="sm"
                onClick={() =>
                  set({
                    links: {
                      ...draft.links,
                      [key]: [
                        ...(draft.links[key].length ? draft.links[key] : [""]),
                        "",
                      ],
                    },
                  })
                }
              >
                <PlusIcon />
                Add link
              </Button>
            </div>
          ))}
        </Section>

        <Section section="PHOTOS" comments={commentsFor("PHOTOS")}>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {draft.photoUrls.map((url, i) => (
              <div key={url + i} className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={url}
                  alt={`Photo ${i + 1}`}
                  className="aspect-square w-full rounded-md object-cover"
                />
                <button
                  type="button"
                  aria-label={`Remove photo ${i + 1}`}
                  onClick={() =>
                    set({
                      photoUrls: draft.photoUrls.filter((_, j) => j !== i),
                    })
                  }
                  className="absolute top-1 right-1 rounded-full bg-card p-1 shadow"
                >
                  <XIcon className="size-4" />
                </button>
              </div>
            ))}
            {draft.photoUrls.length < MAX_PHOTOS ? (
              <button
                type="button"
                onClick={() => photoInput.current?.click()}
                disabled={uploading !== null}
                className="flex aspect-square flex-col items-center justify-center gap-2 rounded-md border border-dashed text-body-sm hover:bg-accent"
              >
                <ImagePlusIcon className="size-6 text-icon-subtle" />
                {uploading === "photo" ? "Uploading…" : "Add photos"}
              </button>
            ) : null}
          </div>
          <p className="text-body-sm text-muted-foreground">
            Up to {MAX_PHOTOS} photos. JPG, PNG or WebP, up to 5 MB each.
          </p>
          <FieldError message={errors.photoUrls} />
          <input
            ref={photoInput}
            type="file"
            hidden
            multiple
            data-testid="photo-input"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => {
              void addPhotos(e.target.files);
              e.target.value = "";
            }}
          />
        </Section>

        <Section section="SUMMARY" comments={commentsFor("SUMMARY")}>
          <div className="space-y-2">
            <Label htmlFor="r-high">Highlights</Label>
            <Textarea
              id="r-high"
              value={draft.highlights}
              onChange={(e) => set({ highlights: e.target.value })}
              placeholder="What went well? What did the teams do?"
              aria-invalid={Boolean(errors.highlights)}
            />
            <FieldError message={errors.highlights} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="r-prob">Problems faced (Optional)</Label>
            <Textarea
              id="r-prob"
              value={draft.problems}
              onChange={(e) => set({ problems: e.target.value })}
            />
          </div>
        </Section>

        <Section section="FEEDBACK" comments={commentsFor("FEEDBACK")}>
          <FeedbackList
            projectId={projectId}
            feedback={page.feedback}
            canHighlight
          />
        </Section>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border bg-card p-4">
          <p className="text-body-sm text-muted-foreground">
            The {approverName(page.project)} gets an alert when you submit.
          </p>
          <div className="flex gap-3">
            {saveButton}
            <Button onClick={trySubmit} disabled={saving || uploading !== null}>
              {sentBack ? "Resubmit for review" : "Submit for review"}
            </Button>
          </div>
        </div>

        <p className="text-center text-body-sm">
          <Link
            href={`/projects/view/?id=${projectId}`}
            className="text-link hover:underline"
          >
            Back to project
          </Link>
        </p>

        <FixAttendanceDialog
          projectId={projectId}
          row={fixRow}
          durationMinutes={page.project.durationMinutes ?? 0}
          stepMinutes={page.attendance.stepMinutes}
          onClose={() => setFixRow(null)}
          onSaved={(res) => {
            setPage({ ...page, attendance: res.attendance });
            setFixRow(null);
          }}
        />

        <AlertDialog open={confirm} onOpenChange={setConfirm}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {sentBack ? "Resubmit this report?" : "Submit this report?"}
              </AlertDialogTitle>
              <AlertDialogDescription>
                It goes to the {approverName(page.project)} for review, and you
                can&apos;t change it while they review it. Volunteers get their
                points once it&apos;s approved.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={() => void submit()}>
                {sentBack ? "Resubmit" : "Submit for review"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </ApproverContext.Provider>
  );
}
