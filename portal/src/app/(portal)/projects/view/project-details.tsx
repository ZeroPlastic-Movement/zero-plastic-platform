"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  CalendarIcon,
  CircleCheckIcon,
  ClockIcon,
  FileTextIcon,
  InfoIcon,
  MapPinIcon,
  TriangleAlertIcon,
  UsersIcon,
  VideoIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Breadcrumb } from "@/components/breadcrumb";
import { FormError } from "@/components/form-error";
import {
  CANCEL_REASONS,
  ProjectStatusBadge,
  REJECT_REASONS,
  SDG_GOALS,
  formatDateTime,
  formatDuration,
  formatLabel,
} from "@/components/project-badges";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  hostName,
  isNational,
  isProjectLeader,
  isProjectReviewer,
  approverName,
  isProjectOverseer,
} from "@/lib/access";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { usesMinuteMarks } from "@/lib/marks";
import { MIN_DAYS_BEFORE } from "@/lib/short-notice";
import type { PortalProject, ProjectEvent } from "@/lib/types";
import { ProjectVolunteers } from "./project-volunteers";
import { ReportCard } from "./report-card";
import { ProjectExcellenceCard } from "@/components/excellence/project-cards";
import { CommitteeCard, canManageClubOf } from "./committee-card";
import { PartnersCard, canEditPartners } from "./partners-card";
import { PointsAndSites, PointsDialog } from "./points-sites";
import { ScheduleDialog } from "./schedule-dialog";

type Open =
  | null
  | "approve"
  | "reject"
  | "cancel"
  | "suspend"
  | "lift"
  | "withdraw"
  | "delete"
  | "schedule";

const HISTORY: Record<string, string> = {
  CREATED: "Draft created",
  SUBMITTED: "Sent for review",
  RESUBMITTED: "Sent again after changes",
  WITHDRAWN: "Withdrawn by the chapter",
  APPROVED: "Approved by the District Director",
  REJECTED: "Changes requested by the District Director",
  CANCELLED: "Cancelled by the chapter",
  RSVP_CLOSED: "RSVP closed",
  RSVP_OPENED: "RSVP opened again",
  SCHEDULE_CHANGED: "Time or place changed by the chapter",
  EDITED: "Edited by the super admin",
  CHAPTER_DEACTIVATED: "Chapter deactivated",
  SUSPENDED: "Suspended by the District Director (points taken back)",
  SUSPENSION_LIFTED: "Suspension lifted (points given back)",
};

/** A national project has no chapter, and the national team approves it. */
const NATIONAL_HISTORY: Record<string, string> = {
  PUBLISHED: "Published by the national team",
  WITHDRAWN: "Withdrawn",
  APPROVED: "Approved",
  REJECTED: "Changes requested",
  CANCELLED: "Cancelled",
  SCHEDULE_CHANGED: "Time or place changed",
  SUSPENDED: "Suspended (points taken back)",
};

export function ProjectDetails() {
  const { user } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const id = params.get("id") ?? "";
  const tabParam = params.get("tab");
  const tab =
    tabParam === "volunteers" || tabParam === "report" ? tabParam : "overview";
  const changeTab = (t: string) =>
    router.replace(
      `/projects/view/?id=${id}${t === "overview" ? "" : `&tab=${t}`}`,
      { scroll: false },
    );
  const [p, setP] = useState<PortalProject | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Open>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    if (!id) {
      setError("This project link is incomplete.");
      return;
    }
    api<PortalProject>(`/portal/projects/${id}`)
      .then((res) => {
        if (res.status === "DRAFT") {
          router.replace(`/projects/edit/?id=${res.id}`);
          return;
        }
        setP(res);
        setError(null);
      })
      .catch((err) => setError(errorMessage(err)));
  }, [id, router]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(load, [load]);

  async function act(path: string, body: unknown, done: string) {
    setBusy(true);
    try {
      const res = await api<PortalProject | undefined>(
        `/portal/projects/${id}${path}`,
        { method: "POST", body },
      );
      toast.success(done);
      setOpen(null);
      if (res) setP(res);
      else load();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function setRsvp(closed: boolean) {
    setBusy(true);
    try {
      setP(
        await api<PortalProject>(`/portal/projects/${id}/rsvp-closed`, {
          method: "PUT",
          body: { closed },
        }),
      );
      toast.success(closed ? "RSVP closed" : "RSVP open again");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await api(`/portal/projects/${id}`, { method: "DELETE" });
      toast.success("Project deleted");
      router.push("/projects/");
    } catch (err) {
      toast.error(errorMessage(err));
      setBusy(false);
    }
  }

  if (error) {
    return (
      <div className="mx-auto max-w-[1000px] space-y-6">
        <Breadcrumb parent="Projects" href="/projects/" />
        <FormError message={error} />
      </div>
    );
  }
  if (!p || !user) {
    return (
      <div className="mx-auto max-w-[1000px] space-y-6">
        <Skeleton className="h-6 w-40" />
        <Skeleton className="h-12 w-96" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }

  async function shareLink() {
    const url = `${window.location.origin}/explore/?project=${p!.id}`;
    try {
      if (navigator.share)
        await navigator.share({ title: p!.title ?? "Project", url });
      else {
        await navigator.clipboard.writeText(url);
        toast.success("Link copied. Anyone can open it, no login needed.");
      }
    } catch {
      // The person closed the share sheet.
    }
  }

  const leader = isProjectLeader(user, p);
  const reviewer = isProjectReviewer(user, p);
  const overseer = isProjectOverseer(user, p);
  const pending = p.status === "PENDING_REVIEW";
  // Volunteers tab from Approved (chapter leader journey 4).
  const tabbed = ["APPROVED", "LIVE", "COMPLETED", "SUSPENDED"].includes(
    p.status,
  );

  const actions: React.ReactNode[] = [];
  if (reviewer && pending) {
    actions.push(
      <Button key="reject" variant="outline" onClick={() => setOpen("reject")}>
        Reject
      </Button>,
      <Button
        key="approve"
        onClick={() => setOpen("approve")}
        disabled={p.datePassed && !user.isSuperAdmin}
      >
        Approve
      </Button>,
    );
  }
  // District Director or above: suspend a fake or unethical project at any stage after approval.
  if (overseer && ["APPROVED", "LIVE", "COMPLETED"].includes(p.status))
    actions.push(
      <Button
        key="suspend"
        variant="destructive"
        onClick={() => setOpen("suspend")}
      >
        Suspend project
      </Button>,
    );
  if (overseer && p.status === "SUSPENDED")
    actions.push(
      <Button key="lift" variant="outline" onClick={() => setOpen("lift")}>
        Lift suspension
      </Button>,
    );
  // The super admin can edit a project that was already sent, at any stage.
  if (
    user.isSuperAdmin &&
    !["DRAFT", "REJECTED", "WITHDRAWN"].includes(p.status)
  )
    actions.push(
      <Button key="edit" variant="outline" asChild>
        <Link href={`/projects/edit/?id=${p.id}`}>Edit project</Link>
      </Button>,
    );
  if (leader) {
    if (pending)
      actions.push(
        <Button
          key="withdraw"
          variant="outline"
          onClick={() => setOpen("withdraw")}
        >
          Withdraw
        </Button>,
      );
    if (p.status === "REJECTED" || p.status === "WITHDRAWN")
      actions.push(
        <Button
          key="delete"
          variant="outline"
          onClick={() => setOpen("delete")}
        >
          Delete
        </Button>,
        <Button key="revise" asChild>
          <Link href={`/projects/edit/?id=${p.id}`}>Revise</Link>
        </Button>,
      );
    if (p.status === "APPROVED")
      actions.push(
        <Button
          key="schedule"
          variant="outline"
          onClick={() => setOpen("schedule")}
        >
          Change time or place
        </Button>,
      );
    if (p.status === "APPROVED")
      actions.push(
        <Button
          key="rsvp"
          variant="outline"
          onClick={() => void setRsvp(!p.rsvpClosed)}
          disabled={busy}
        >
          {p.rsvpClosed ? "Open RSVP" : "Close RSVP"}
        </Button>,
      );
    // Design: Project Details 3 (Approved) has Share link; a cancelled project has Duplicate project.
    if (p.status === "APPROVED" || p.status === "LIVE")
      actions.push(
        <Button key="share" variant="outline" onClick={() => void shareLink()}>
          Share link
        </Button>,
      );
    if (p.status === "CANCELLED" && !p.isNational)
      actions.push(
        <Button key="duplicate" variant="outline" asChild>
          <Link href={`/projects/new/?duplicate=${p.id}`}>
            Duplicate project
          </Link>
        </Button>,
      );
    if (p.status === "APPROVED" || p.status === "LIVE")
      actions.push(
        <Button
          key="cancel"
          variant="destructive"
          onClick={() => setOpen("cancel")}
        >
          Cancel project
        </Button>,
      );
  }

  return (
    <div className="mx-auto max-w-[1000px] space-y-6">
      <Breadcrumb
        parent="Projects"
        href="/projects/"
        current={p.title ?? "Project"}
      />
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <h1 className="text-display-md text-contrast">
            {p.title ?? "Untitled project"}
          </h1>
          <div className="flex flex-wrap items-center gap-3">
            <ProjectStatusBadge status={p.status} />
            <span className="text-body-md">
              {hostName(p)} · {formatDateTime(p.startAt)}
            </span>
          </div>
        </div>
        {actions.length ? (
          <div className="flex flex-wrap gap-3">{actions}</div>
        ) : null}
      </header>

      <StatusBanner p={p} reviewer={reviewer} superAdmin={user.isSuperAdmin} />
      {p.shortNoticeMarks ? (
        <p
          className="flex gap-3 rounded-md bg-warning-light p-4 text-body-md text-warning"
          role="status"
        >
          <TriangleAlertIcon className="size-5 shrink-0" />
          Sent less than {MIN_DAYS_BEFORE} days before the event, so{" "}
          {p.shortNoticeMarks} marks come off its project rating (the Project
          Excellence score out of 100).
        </p>
      ) : null}

      {tabbed ? (
        <Tabs value={tab} onValueChange={changeTab}>
          <TabsList>
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="volunteers">Volunteers</TabsTrigger>
            {p.status === "COMPLETED" ? (
              <TabsTrigger value="report">Report</TabsTrigger>
            ) : null}
          </TabsList>
          <TabsContent value="overview" className="pt-4">
            <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
              <div className="space-y-6">
                {p.coverUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={p.coverUrl}
                    alt=""
                    className="max-h-80 w-full rounded-md object-cover"
                  />
                ) : null}
                <section className="rounded-md border bg-card p-6">
                  <h2 className="text-heading-sm text-contrast">
                    About this project
                  </h2>
                  <p className="mt-3 text-body-md whitespace-pre-line">
                    {p.description ?? "No description."}
                  </p>
                  {p.sdgGoals.length ? (
                    <div className="mt-4 flex flex-wrap gap-2">
                      {p.sdgGoals.map((g) => (
                        <span
                          key={g}
                          className="rounded-full border px-3 py-1 text-body-sm"
                        >
                          {g}. {SDG_GOALS[g]}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </section>
                <PartnersCard
                  project={p}
                  canEdit={canEditPartners(user, p)}
                  onChanged={load}
                />
                <CommitteeCard
                  project={p}
                  canEdit={canManageClubOf(user, p)}
                  onChanged={load}
                />
                {p.documents.length ? (
                  <section className="rounded-md border bg-card p-6">
                    <h2 className="text-heading-sm text-contrast">Documents</h2>
                    <ul className="mt-3 space-y-2">
                      {p.documents.map((d) => (
                        <li key={d.url} className="flex items-center gap-2">
                          <FileTextIcon className="size-4 text-icon-subtle" />
                          <a
                            href={d.url}
                            target="_blank"
                            rel="noreferrer"
                            className="text-body-md text-link hover:underline"
                          >
                            {d.fileName}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : null}
                <History
                  events={p.history ?? []}
                  national={Boolean(p.isNational)}
                />
              </div>
              <aside className="h-fit space-y-4 rounded-md border bg-card p-5 text-body-md">
                <Fact icon={CalendarIcon} label="Date">
                  {formatDateTime(p.startAt)}
                </Fact>
                <Fact icon={ClockIcon} label="Duration">
                  {formatDuration(p.durationMinutes)}
                </Fact>
                {p.format === "ONLINE" ? (
                  <Fact icon={VideoIcon} label="Online">
                    {p.meetingUrl ? (
                      <a
                        href={p.meetingUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="break-all text-link hover:underline"
                      >
                        {p.meetingUrl}
                      </a>
                    ) : (
                      "—"
                    )}
                  </Fact>
                ) : (
                  <Fact icon={MapPinIcon} label={formatLabel(p.format)}>
                    {p.locationName ?? "—"}
                    {p.latitude !== null && p.longitude !== null ? (
                      <>
                        <br />
                        <a
                          className="text-body-sm text-link hover:underline"
                          href={`https://www.google.com/maps?q=${p.latitude},${p.longitude}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Open in Google Maps
                        </a>
                        <span className="block text-body-sm text-muted-foreground">
                          Check-in radius {p.checkInRadiusM ?? "—"} m
                        </span>
                      </>
                    ) : null}
                  </Fact>
                )}
                <Fact icon={UsersIcon} label="Expected">
                  {p.expectedParticipants
                    ? `${p.expectedParticipants} volunteers`
                    : "—"}
                </Fact>
                <PointsAndSites
                  project={p}
                  canChange={reviewer}
                  canChangeDistricts={isNational(user)}
                  onChanged={setP}
                />
                {p.status === "APPROVED" ? (
                  <Fact icon={InfoIcon} label="RSVP">
                    {p.rsvpClosed ? "Closed" : "Open"}
                  </Fact>
                ) : null}
              </aside>
            </div>
          </TabsContent>
          <TabsContent value="volunteers" className="pt-4">
            <ProjectVolunteers
              projectId={p.id}
              clubId={p.club?.id ?? null}
              clubName={p.club?.name ?? null}
              minuteMarks={usesMinuteMarks(p)}
            />
          </TabsContent>
          {p.status === "COMPLETED" ? (
            <TabsContent value="report" className="pt-4">
              <ReportCard projectId={p.id} leader={leader} />
              <ProjectExcellenceCard projectId={p.id} />
            </TabsContent>
          ) : null}
        </Tabs>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
          <div className="space-y-6">
            {p.coverUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={p.coverUrl}
                alt=""
                className="max-h-80 w-full rounded-md object-cover"
              />
            ) : null}
            <section className="rounded-md border bg-card p-6">
              <h2 className="text-heading-sm text-contrast">
                About this project
              </h2>
              <p className="mt-3 text-body-md whitespace-pre-line">
                {p.description ?? "No description."}
              </p>
              {p.sdgGoals.length ? (
                <div className="mt-4 flex flex-wrap gap-2">
                  {p.sdgGoals.map((g) => (
                    <span
                      key={g}
                      className="rounded-full border px-3 py-1 text-body-sm"
                    >
                      {g}. {SDG_GOALS[g]}
                    </span>
                  ))}
                </div>
              ) : null}
            </section>
            <PartnersCard
              project={p}
              canEdit={canEditPartners(user, p)}
              onChanged={load}
            />
            <CommitteeCard
              project={p}
              canEdit={canManageClubOf(user, p)}
              onChanged={load}
            />
            {p.documents.length ? (
              <section className="rounded-md border bg-card p-6">
                <h2 className="text-heading-sm text-contrast">Documents</h2>
                <ul className="mt-3 space-y-2">
                  {p.documents.map((d) => (
                    <li key={d.url} className="flex items-center gap-2">
                      <FileTextIcon className="size-4 text-icon-subtle" />
                      <a
                        href={d.url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-body-md text-link hover:underline"
                      >
                        {d.fileName}
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            <History
              events={p.history ?? []}
              national={Boolean(p.isNational)}
            />
          </div>
          <aside className="h-fit space-y-4 rounded-md border bg-card p-5 text-body-md">
            <Fact icon={CalendarIcon} label="Date">
              {formatDateTime(p.startAt)}
            </Fact>
            <Fact icon={ClockIcon} label="Duration">
              {formatDuration(p.durationMinutes)}
            </Fact>
            {p.format === "ONLINE" ? (
              <Fact icon={VideoIcon} label="Online">
                {p.meetingUrl ? (
                  <a
                    href={p.meetingUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="break-all text-link hover:underline"
                  >
                    {p.meetingUrl}
                  </a>
                ) : (
                  "—"
                )}
              </Fact>
            ) : (
              <Fact icon={MapPinIcon} label={formatLabel(p.format)}>
                {p.locationName ?? "—"}
                {p.latitude !== null && p.longitude !== null ? (
                  <>
                    <br />
                    <a
                      className="text-body-sm text-link hover:underline"
                      href={`https://www.google.com/maps?q=${p.latitude},${p.longitude}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Open in Google Maps
                    </a>
                    <span className="block text-body-sm text-muted-foreground">
                      Check-in radius {p.checkInRadiusM ?? "—"} m
                    </span>
                  </>
                ) : null}
              </Fact>
            )}
            <Fact icon={UsersIcon} label="Expected">
              {p.expectedParticipants
                ? `${p.expectedParticipants} volunteers`
                : "—"}
            </Fact>
            <PointsAndSites
              project={p}
              canChange={reviewer}
              canChangeDistricts={isNational(user)}
              onChanged={setP}
            />
            {p.status === "APPROVED" ? (
              <Fact icon={InfoIcon} label="RSVP">
                {p.rsvpClosed ? "Closed" : "Open"}
              </Fact>
            ) : null}
          </aside>
        </div>
      )}

      <ConfirmDialog
        open={open === "approve" && usesMinuteMarks(p)}
        onOpenChange={(o) => !o && setOpen(null)}
        title="Approve this project?"
        text="It goes live in the volunteer app straight away, and Volunteers can RSVP. They get 1 mark for each minute they attend. The project and its committee are rated later, with the report."
        confirm="Approve"
        busy={busy}
        onConfirm={() =>
          void act(
            "/approve",
            {},
            "Project approved. It's now live in the volunteer app.",
          )
        }
      />
      <PointsDialog
        open={open === "approve" && !usesMinuteMarks(p)}
        onOpenChange={(o) => !o && setOpen(null)}
        title="Approve this project?"
        description={
          p.suggestedPoints != null
            ? `It goes live in the volunteer app straight away. The ${p.isNational ? "project head" : "chapter"} suggested ${p.suggestedPoints} points each; you decide.`
            : "It goes live in the volunteer app straight away, and Volunteers can RSVP. Choose the points."
        }
        initial={p.suggestedPoints ?? null}
        confirm="Approve"
        onSave={(fixedPoints) =>
          act(
            "/approve",
            { fixedPoints },
            "Project approved. It's now live in the volunteer app.",
          )
        }
      />
      <ConfirmDialog
        open={open === "withdraw"}
        onOpenChange={(o) => !o && setOpen(null)}
        title="Withdraw this project?"
        text={`It goes back to you, out of the ${approverName(p)}'s queue. You can change it and send it again.`}
        confirm="Withdraw"
        busy={busy}
        onConfirm={() => void act("/withdraw", undefined, "Project withdrawn")}
      />
      <ConfirmDialog
        open={open === "delete"}
        onOpenChange={(o) => !o && setOpen(null)}
        title="Delete this project?"
        text="It's removed from your projects. This can't be undone."
        confirm="Delete project"
        destructive
        busy={busy}
        onConfirm={() => void remove()}
      />
      <ReasonDialog
        open={open === "reject"}
        onOpenChange={(o) => !o && setOpen(null)}
        title="Reject this project?"
        text={`The ${p.isNational ? "project head" : "chapter leader"} sees your reason and note, and can change the project and send it again.`}
        reasons={REJECT_REASONS}
        confirm="Reject project"
        busy={busy}
        onConfirm={(reason, note) =>
          void act(
            "/reject",
            { reason, note },
            p.isNational
              ? "Project sent back to the project head"
              : "Project sent back to the chapter",
          )
        }
      />
      <ScheduleDialog
        project={p}
        open={open === "schedule"}
        onOpenChange={(o) => !o && setOpen(null)}
        onDone={(res) => {
          setOpen(null);
          setP(res);
        }}
      />
      <NoteDialog
        open={open === "suspend"}
        onOpenChange={(o) => !o && setOpen(null)}
        title="Suspend this project?"
        text="Use this when a project turns out to be fake or unethical. It stays on record, shown in red as Suspended. Every Volunteer loses the points this project gave them, including manual points; gems are not touched. The Volunteers and the project's leaders see your reason. You can lift it later."
        label="Reason (at least 10 characters)"
        confirm="Suspend project"
        destructive
        busy={busy}
        onConfirm={(reason) =>
          void act(
            "/suspend",
            { reason },
            "Project suspended. Its points were taken back.",
          )
        }
      />
      <NoteDialog
        open={open === "lift"}
        onOpenChange={(o) => !o && setOpen(null)}
        title="Lift the suspension?"
        text="The project goes back to normal and every Volunteer gets back the points it gave them."
        label="Why is it being lifted? (at least 10 characters)"
        confirm="Lift suspension"
        busy={busy}
        onConfirm={(reason) =>
          void act(
            "/lift-suspension",
            { reason },
            "Suspension lifted. Points given back.",
          )
        }
      />
      <ReasonDialog
        open={open === "cancel"}
        onOpenChange={(o) => !o && setOpen(null)}
        title="Cancel this project?"
        text="This can't be undone. Your note goes to the Volunteers who RSVP'd."
        reasons={CANCEL_REASONS}
        confirm="Cancel project"
        destructive
        busy={busy}
        onConfirm={(reason, note) =>
          void act("/cancel", { reason, note }, "Project cancelled")
        }
      />
    </div>
  );
}

function StatusBanner({
  p,
  reviewer,
  superAdmin,
}: {
  p: PortalProject;
  reviewer: boolean;
  superAdmin: boolean;
}) {
  const days = p.daysToEvent;
  const when =
    days === null
      ? ""
      : days > 1
        ? ` The event is in ${days} days.`
        : days === 1
          ? " The event is tomorrow."
          : "";
  let tone = "bg-info-light text-info";
  let Icon = InfoIcon;
  let text: React.ReactNode = null;
  switch (p.status) {
    case "PENDING_REVIEW":
      if (p.datePassed) {
        tone = "bg-warning-light text-warning";
        Icon = TriangleAlertIcon;
        text = superAdmin
          ? "The event date has passed while this was waiting. You can still approve it, or edit the project to change the date."
          : reviewer
            ? "The event date has passed while this was waiting. You can only reject it, so the leader can pick a new date."
            : "The event date passed before it was reviewed. Withdraw it, pick a new date and send it again.";
      } else {
        text = `${p.resubmitted ? "Resubmitted after changes. " : ""}${reviewer ? "Waiting for your review." : `Waiting for the ${approverName(p)} to review it.`}${when}`;
      }
      break;
    case "REJECTED":
      tone = "bg-error-light text-error";
      Icon = TriangleAlertIcon;
      text = (
        <>
          Changes requested
          {p.latestReview?.reason
            ? `: ${REJECT_REASONS[p.latestReview.reason]}`
            : ""}
          .{p.latestReview?.note ? ` "${p.latestReview.note}"` : ""}{" "}
          {reviewer
            ? "Waiting for the leader to revise it."
            : "Revise it and send it again."}
        </>
      );
      break;
    case "APPROVED":
      tone = "bg-success-light text-success";
      Icon = CircleCheckIcon;
      text = `Approved. It's live in the volunteer app, and Volunteers can RSVP${p.rsvpClosed ? " (RSVP is closed now)" : ""}.${when}`;
      break;
    case "LIVE":
      tone = "bg-success-light text-success";
      Icon = CircleCheckIcon;
      text = "This project is happening now.";
      break;
    case "COMPLETED":
      text =
        "This project has ended. Its report is due 7 days after the project. The Report tab shows where it is.";
      break;
    case "WITHDRAWN":
      text = `${p.isNational ? "This project was withdrawn." : "The chapter withdrew this project."} It's not waiting for review.`;
      break;
    case "SUSPENDED":
      tone = "bg-error-light text-error";
      Icon = InfoIcon;
      text = `Suspended${p.suspendedAt ? ` on ${new Date(p.suspendedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}` : ""}. The points it gave Volunteers were taken back.${p.suspendReason ? ` Reason: "${p.suspendReason}"` : ""}`;
      break;
    case "CANCELLED":
      tone = "bg-muted text-foreground";
      text = `Cancelled${p.cancelReason ? `: ${CANCEL_REASONS[p.cancelReason]}` : ""}.${p.cancelNote ? ` "${p.cancelNote}"` : ""}`;
      break;
    default:
      return null;
  }
  return (
    <div className={`flex gap-3 rounded-md p-4 ${tone}`} role="status">
      <Icon className="size-5 shrink-0" />
      <p className="text-body-md">{text}</p>
    </div>
  );
}

function History({
  events,
  national,
}: {
  events: ProjectEvent[];
  national: boolean;
}) {
  if (!events.length) return null;
  return (
    <section className="rounded-md border bg-card p-6">
      <h2 className="text-heading-sm text-contrast">History</h2>
      <ol className="mt-4 space-y-3">
        {[...events].reverse().map((e, i) => (
          <li key={i} className="flex gap-3">
            <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary" />
            <div>
              <p className="text-body-md text-contrast">
                {(national ? NATIONAL_HISTORY[e.type] : null) ??
                  HISTORY[e.type] ??
                  e.type}
              </p>
              {e.data?.note ? (
                <p className="text-body-sm">&ldquo;{e.data.note}&rdquo;</p>
              ) : null}
              <p className="text-body-sm text-muted-foreground">
                {formatDateTime(e.createdAt)}
              </p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Fact({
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
      <div className="min-w-0">
        <p className="text-body-sm text-muted-foreground">{label}</p>
        <div className="text-contrast">{children}</div>
      </div>
    </div>
  );
}

function ConfirmDialog(props: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  text: string;
  confirm: string;
  destructive?: boolean;
  busy: boolean;
  onConfirm: () => void;
}) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle className="text-heading-md">{props.title}</DialogTitle>
          <DialogDescription>{props.text}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => props.onOpenChange(false)}
            disabled={props.busy}
          >
            Cancel
          </Button>
          <Button
            variant={props.destructive ? "destructive" : "default"}
            onClick={props.onConfirm}
            disabled={props.busy}
          >
            {props.busy ? "Saving…" : props.confirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ReasonDialog<R extends string>(props: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  text: string;
  reasons: Record<R, string>;
  confirm: string;
  destructive?: boolean;
  busy: boolean;
  onConfirm: (reason: R, note: string) => void;
}) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-[520px]">
        {props.open ? <ReasonForm {...props} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function ReasonForm<R extends string>(props: {
  onOpenChange: (o: boolean) => void;
  title: string;
  text: string;
  reasons: Record<R, string>;
  confirm: string;
  destructive?: boolean;
  busy: boolean;
  onConfirm: (reason: R, note: string) => void;
}) {
  const [reason, setReason] = useState<R | "">("");
  const [note, setNote] = useState("");
  const ready = reason !== "" && note.trim().length >= 2;
  return (
    <div className="space-y-6">
      <DialogHeader>
        <DialogTitle className="text-heading-md">{props.title}</DialogTitle>
        <DialogDescription>{props.text}</DialogDescription>
      </DialogHeader>
      <div className="space-y-2">
        <Label>Reason</Label>
        <RadioGroup value={reason} onValueChange={(v) => setReason(v as R)}>
          {(Object.entries(props.reasons) as Array<[R, string]>).map(
            ([value, label]) => (
              <label
                key={value}
                className="flex items-center gap-3 text-body-md"
              >
                <RadioGroupItem value={value} />
                {label}
              </label>
            ),
          )}
        </RadioGroup>
      </div>
      <div className="space-y-2">
        <Label htmlFor="reason-note">Note</Label>
        <Textarea
          id="reason-note"
          rows={4}
          maxLength={1000}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>
      <DialogFooter>
        <Button
          variant="outline"
          onClick={() => props.onOpenChange(false)}
          disabled={props.busy}
        >
          Back
        </Button>
        <Button
          variant={props.destructive ? "destructive" : "default"}
          disabled={!ready || props.busy}
          onClick={() => reason && props.onConfirm(reason as R, note.trim())}
        >
          {props.busy ? "Saving…" : props.confirm}
        </Button>
      </DialogFooter>
    </div>
  );
}

function NoteDialog(props: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  text: string;
  label: string;
  confirm: string;
  destructive?: boolean;
  busy: boolean;
  onConfirm: (note: string) => void;
}) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-[520px]">
        {props.open ? <NoteForm {...props} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function NoteForm(props: {
  onOpenChange: (o: boolean) => void;
  title: string;
  text: string;
  label: string;
  confirm: string;
  destructive?: boolean;
  busy: boolean;
  onConfirm: (note: string) => void;
}) {
  const [note, setNote] = useState("");
  const ready = note.trim().length >= 10;
  return (
    <div className="space-y-6">
      <DialogHeader>
        <DialogTitle className="text-heading-md">{props.title}</DialogTitle>
        <DialogDescription>{props.text}</DialogDescription>
      </DialogHeader>
      <div className="space-y-2">
        <Label htmlFor="note-dialog">{props.label}</Label>
        <Textarea
          id="note-dialog"
          rows={4}
          maxLength={1000}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>
      <DialogFooter>
        <Button
          variant="outline"
          onClick={() => props.onOpenChange(false)}
          disabled={props.busy}
        >
          Back
        </Button>
        <Button
          variant={props.destructive ? "destructive" : "default"}
          disabled={!ready || props.busy}
          onClick={() => props.onConfirm(note.trim())}
        >
          {props.busy ? "Saving…" : props.confirm}
        </Button>
      </DialogFooter>
    </div>
  );
}
