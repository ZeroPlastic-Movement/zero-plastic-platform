"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  CheckIcon,
  FileTextIcon,
  ImageIcon,
  InfoIcon,
  Trash2Icon,
  TriangleAlertIcon,
  UploadIcon,
} from "lucide-react";
import { toast } from "sonner";
import { ClubOptions } from "@/components/club-options";
import { Breadcrumb } from "@/components/breadcrumb";
import { FormError } from "@/components/form-error";
import {
  ProjectStatusBadge,
  SDG_GOALS,
  formatDateTime,
  formatDuration,
  formatLabel,
} from "@/components/project-badges";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  canCreateProjects,
  clubIds,
  hostName,
  isNational,
  projectIds,
  NATIONAL_ORGANISER,
  approverName,
} from "@/lib/access";
import { Checkbox } from "@/components/ui/checkbox";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { usesMinuteMarks } from "@/lib/marks";
import {
  LATE_TEXT,
  MIN_DAYS_BEFORE,
  SHORT_NOTICE_MARKS,
  losesMarks,
} from "@/lib/short-notice";
import type {
  ClubListItem,
  District,
  PortalProject,
  ProjectFormat,
} from "@/lib/types";
import { uploadFile } from "@/lib/upload";
import { PartnersCard, canEditPartners } from "./view/partners-card";
import { DiscoverFields } from "./discover-fields";
import { cn } from "@/lib/utils";

/** Organiser choice for a project by ZeroPlastic National Movement (stored in draft.clubId until saved). */
const NATIONAL = "NATIONAL";
const STEPS = ["Details", "Date and location", "Partners", "Review and submit"];
const PARTICIPANT_CHIPS = [10, 25, 50, 100];
const DURATIONS = [30, 60, 90, 120, 150, 180, 240, 300, 360, 480];

interface Draft {
  /** Who organises it: a chapter's id, or NATIONAL. */
  clubId: string;
  title: string;
  coverUrl: string;
  description: string;
  format: ProjectFormat | "";
  sdgGoals: number[];
  date: string;
  time: string;
  durationMinutes: string;
  locationName: string;
  latitude: string;
  longitude: string;
  checkInRadiusM: number;
  meetingUrl: string;
  expectedParticipants: string;
  suggestedPoints: string;
  /** National projects: marks on top of 1 a minute (super admin). */
  extraMarks: string;
  causes: string[];
  skillsNeeded: string[];
  maxVolunteers: string;
  familyFriendly: boolean;
  transportProvided: boolean;
  transportNote: string;
  rsvpQuestion: string;
  sites: SiteDraft[];
  /** Trail projects: Volunteers check out at a different finish point. */
  separateCheckOut: boolean;
  checkOutLocationName: string;
  checkOutLatitude: string;
  checkOutLongitude: string;
  checkOutRadiusM: number;
  /** New national project: districts whose Directors help on the ground (optional). */
  districtIds: string[];
  documents: Array<{ fileName: string; url: string }>;
}

interface SiteDraft {
  name: string;
  latitude: string;
  longitude: string;
  checkInRadiusM: number;
}

const coordOk = (v: string) => v !== "" && !Number.isNaN(Number(v));

const EMPTY: Draft = {
  clubId: "",
  title: "",
  coverUrl: "",
  description: "",
  format: "",
  sdgGoals: [],
  date: "",
  time: "09:00",
  durationMinutes: "180",
  locationName: "",
  latitude: "",
  longitude: "",
  checkInRadiusM: 100,
  meetingUrl: "",
  expectedParticipants: "",
  suggestedPoints: "",
  extraMarks: "",
  causes: [],
  skillsNeeded: [],
  maxVolunteers: "",
  familyFriendly: false,
  transportProvided: false,
  transportNote: "",
  rsvpQuestion: "",
  sites: [],
  separateCheckOut: false,
  checkOutLocationName: "",
  checkOutLatitude: "",
  checkOutLongitude: "",
  checkOutRadiusM: 200,
  districtIds: [],
  documents: [],
};

const pad = (n: number) => String(n).padStart(2, "0");
const localDate = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Whole marks from 0 to 1,000, or null when what was typed isn't one. */
const extraOf = (d: Draft): number | null => {
  const n = Number(d.extraMarks);
  return Number.isInteger(n) && n >= 0 && n <= 1000 ? n : null;
};

const startOf = (d: Draft): Date | null =>
  d.date && d.time ? new Date(`${d.date}T${d.time}`) : null;

function fromProject(p: PortalProject): Draft {
  const start = p.startAt ? new Date(p.startAt) : null;
  return {
    clubId: p.isNational ? NATIONAL : (p.club?.id ?? ""),
    title: p.title ?? "",
    coverUrl: p.coverUrl ?? "",
    description: p.description ?? "",
    format: p.format ?? "",
    sdgGoals: p.sdgGoals ?? [],
    date: start ? localDate(start) : "",
    time: start
      ? `${pad(start.getHours())}:${pad(start.getMinutes())}`
      : "09:00",
    durationMinutes: p.durationMinutes ? String(p.durationMinutes) : "180",
    locationName: p.locationName ?? "",
    latitude: p.latitude?.toString() ?? "",
    longitude: p.longitude?.toString() ?? "",
    checkInRadiusM: p.checkInRadiusM ?? 100,
    meetingUrl: p.meetingUrl ?? "",
    expectedParticipants: p.expectedParticipants?.toString() ?? "",
    suggestedPoints: p.suggestedPoints?.toString() ?? "",
    extraMarks: p.extraMarks ? String(p.extraMarks) : "",
    causes: p.causes ?? [],
    skillsNeeded: p.skillsNeeded ?? [],
    maxVolunteers: p.maxVolunteers?.toString() ?? "",
    familyFriendly: p.familyFriendly ?? false,
    transportProvided: p.transportProvided ?? false,
    transportNote: p.transportNote ?? "",
    rsvpQuestion: p.rsvpQuestion ?? "",
    sites: (p.sites ?? []).map((x) => ({
      name: x.name,
      latitude: String(x.latitude),
      longitude: String(x.longitude),
      checkInRadiusM: x.checkInRadiusM,
    })),
    separateCheckOut: p.separateCheckOut ?? false,
    checkOutLocationName: p.checkOutPoint?.name ?? "",
    checkOutLatitude: p.checkOutPoint?.latitude?.toString() ?? "",
    checkOutLongitude: p.checkOutPoint?.longitude?.toString() ?? "",
    checkOutRadiusM: p.checkOutPoint?.radiusM ?? 200,
    districtIds: (p.districts ?? []).map((d) => d.id),
    documents: p.documents,
  };
}

/** Only fields that have a value are sent, so a half-filled draft can be saved. */
function toBody(d: Draft, step: number): Record<string, unknown> {
  const body: Record<string, unknown> = { lastSavedStep: step };
  if (d.title.trim()) body.title = d.title.trim();
  if (d.coverUrl) body.coverUrl = d.coverUrl;
  if (d.description.trim()) body.description = d.description.trim();
  if (d.format) body.format = d.format;
  body.sdgGoals = d.sdgGoals;
  if (d.date && d.time)
    body.startAt = new Date(`${d.date}T${d.time}`).toISOString();
  if (d.durationMinutes) body.durationMinutes = Number(d.durationMinutes);
  if (d.format === "IN_PERSON") {
    if (d.locationName.trim()) body.locationName = d.locationName.trim();
    if (d.latitude !== "" && !Number.isNaN(Number(d.latitude)))
      body.latitude = Number(d.latitude);
    if (d.longitude !== "" && !Number.isNaN(Number(d.longitude)))
      body.longitude = Number(d.longitude);
    body.checkInRadiusM = d.checkInRadiusM;
    // Only finished extra sites are saved; half-typed ones stay in the form.
    body.sites = d.sites
      .filter(
        (x) => x.name.trim() && coordOk(x.latitude) && coordOk(x.longitude),
      )
      .map((x) => ({
        name: x.name.trim(),
        latitude: Number(x.latitude),
        longitude: Number(x.longitude),
        checkInRadiusM: x.checkInRadiusM,
      }));
    body.separateCheckOut = d.separateCheckOut;
    if (d.separateCheckOut) {
      body.checkOutLocationName = d.checkOutLocationName.trim();
      body.checkOutLatitude = coordOk(d.checkOutLatitude)
        ? Number(d.checkOutLatitude)
        : null;
      body.checkOutLongitude = coordOk(d.checkOutLongitude)
        ? Number(d.checkOutLongitude)
        : null;
      body.checkOutRadiusM = d.checkOutRadiusM;
    }
  }
  if (d.format === "ONLINE" && d.meetingUrl.trim())
    body.meetingUrl = d.meetingUrl.trim();
  if (d.expectedParticipants)
    body.expectedParticipants = Number(d.expectedParticipants);
  body.suggestedPoints =
    d.suggestedPoints && Number(d.suggestedPoints) >= 1
      ? Math.round(Number(d.suggestedPoints))
      : null;
  body.causes = d.causes;
  body.skillsNeeded = d.skillsNeeded;
  body.maxVolunteers =
    d.maxVolunteers && Number(d.maxVolunteers) >= 1
      ? Math.round(Number(d.maxVolunteers))
      : null;
  body.familyFriendly = d.familyFriendly;
  body.transportProvided = d.transportProvided;
  body.transportNote = d.transportProvided ? d.transportNote.trim() : "";
  body.rsvpQuestion = d.rsvpQuestion.trim();
  body.documents = d.documents;
  return body;
}

type Errors = Partial<Record<string, string>>;

/**
 * Mirrors what the API needs before a project can be sent (projectService.missingForSubmit).
 * The super admin can pick any date, also one that has passed.
 */
function stepErrors(d: Draft, step: number, anyDate: boolean): Errors {
  const e: Errors = {};
  if (step === 1) {
    if (!d.title.trim()) e.title = "Enter a title";
    if (!d.coverUrl) e.coverUrl = "Add a cover image";
    if (!d.description.trim()) e.description = "Write a short description";
    if (!d.format) e.format = "Choose in person or online";
    if (d.sdgGoals.length === 0) e.sdgGoals = "Pick at least one goal";
  }
  if (step === 2) {
    if (!d.date) e.date = "Pick a date";
    else if (!anyDate && d.time && startOf(d)! <= new Date())
      e.date = "Pick a date and time in the future";
    if (!d.time) e.time = "Pick a start time";
    if (!d.expectedParticipants || Number(d.expectedParticipants) < 1)
      e.expectedParticipants = "Enter how many volunteers you expect";
    if (d.format === "IN_PERSON") {
      if (!d.locationName.trim()) e.locationName = "Enter the location";
      const lat = Number(d.latitude);
      const lng = Number(d.longitude);
      if (d.latitude === "" || Number.isNaN(lat) || lat < -90 || lat > 90)
        e.latitude = "Enter a latitude between -90 and 90";
      if (d.longitude === "" || Number.isNaN(lng) || lng < -180 || lng > 180)
        e.longitude = "Enter a longitude between -180 and 180";
      if (d.separateCheckOut) {
        if (!d.checkOutLocationName.trim())
          e.checkOutLocationName = "Enter the finish point";
        const flat = Number(d.checkOutLatitude);
        const flng = Number(d.checkOutLongitude);
        if (!coordOk(d.checkOutLatitude) || flat < -90 || flat > 90)
          e.checkOutLatitude = "Enter a latitude between -90 and 90";
        if (!coordOk(d.checkOutLongitude) || flng < -180 || flng > 180)
          e.checkOutLongitude = "Enter a longitude between -180 and 180";
      }
    }
    if (d.format !== "ONLINE" && extraOf(d) === null)
      e.extraMarks = "Enter a whole number from 0 to 1,000";
    if (d.format === "ONLINE" && !/^https?:\/\/\S+$/.test(d.meetingUrl.trim()))
      e.meetingUrl = "Enter the meeting link (starting with https://)";
  }
  return e;
}

export function ProjectEditor() {
  const { user } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const id = params.get("id");
  const duplicateOf = id ? null : params.get("duplicate");
  const wantsNational = params.get("national") === "1";

  const [project, setProject] = useState<PortalProject | null>(null);
  const [clubs, setClubs] = useState<ClubListItem[]>([]);
  const [allDistricts, setAllDistricts] = useState<District[]>([]);
  const [draft, setDraft] = useState<Draft>(() =>
    wantsNational ? { ...EMPTY, clubId: NATIONAL } : EMPTY,
  );
  const [step, setStep] = useState(1);
  const [showErrors, setShowErrors] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(id));
  const [saving, setSaving] = useState(false);
  /** Super admin, on a project that was already sent: all steps open, saved without sending again. */
  const [editing, setEditing] = useState(false);
  const [clearNotice, setClearNotice] = useState(false);
  const superAdmin = !!user?.isSuperAdmin;
  const allowed = user
    ? canCreateProjects(user) ||
      isNational(user) ||
      (Boolean(id) && projectIds(user).length > 0)
    : false;
  // Only the national team can pick ZeroPlastic National Movement as the organiser.
  const nationalTeam = !!user && isNational(user);
  const national = project
    ? Boolean(project.isNational)
    : draft.clubId === NATIONAL && nationalTeam;

  const minuteMarks = !project || usesMinuteMarks(project);
  const canAddMarks = superAdmin && national && minuteMarks;

  // The national team publishes its own project straight away; a project head sends it for approval.
  const publishes = national && nationalTeam;

  useEffect(() => {
    if (user && !allowed) router.replace("/projects/");
  }, [user, allowed, router]);

  useEffect(() => {
    if (!national || project) return;
    api<District[]>("/portal/districts")
      .then(setAllDistricts)
      .catch(() => setAllDistricts([]));
  }, [national, project]);

  useEffect(() => {
    if (!allowed || !canCreateProjects(user!)) return;
    api<ClubListItem[]>("/portal/clubs")
      .then((list) => {
        const own = user!.isSuperAdmin
          ? list
          : list.filter((c) => clubIds(user!).includes(c.id));
        const active = own.filter((c) => c.status === "ACTIVE");
        setClubs(active);
        // The national team picks the organiser itself, so a project never goes out under the wrong name.
        if (isNational(user!)) return;
        setDraft((d) =>
          d.clubId || active.length === 0 ? d : { ...d, clubId: active[0].id },
        );
      })
      .catch(() => setClubs([]));
  }, [allowed, user]);

  useEffect(() => {
    if (!id || !allowed) return;
    api<PortalProject>(`/portal/projects/${id}`)
      .then((p) => {
        const sent = !["DRAFT", "REJECTED", "WITHDRAWN"].includes(p.status);
        if (sent && !superAdmin) {
          router.replace(`/projects/view/?id=${p.id}`);
          return;
        }
        setEditing(sent);
        setProject(p);
        setDraft(fromProject(p));
        // Drafts reopen at the last saved step (design: Create Project 8 to 11); revisions start at step 1.
        setStep(
          p.status === "DRAFT" ? Math.min(Math.max(p.lastSavedStep, 1), 4) : 1,
        );
      })
      .catch((err) => setError(errorMessage(err)))
      .finally(() => setLoading(false));
  }, [id, allowed, superAdmin, router]);

  // Duplicate project (design: cancelled project action): copy the details into a new draft.
  // The date is left empty: the copy is for another day.
  useEffect(() => {
    if (!duplicateOf || !allowed) return;
    api<PortalProject>(`/portal/projects/${duplicateOf}`)
      .then((p) => {
        if (p.isNational) return;
        setDraft((d) => ({
          ...fromProject(p),
          clubId: p.club?.id ?? d.clubId,
          date: "",
          documents: [],
        }));
        toast.success("Details copied. Pick a new date.");
      })
      .catch((err) => setError(errorMessage(err)));
  }, [duplicateOf, allowed]);

  const set = (patch: Partial<Draft>) => {
    if (patch.clubId) setError(null);
    setDraft((d) => ({ ...d, ...patch }));
  };
  /** An older project can lack details; editing it doesn't ask for those. */
  function problems(s: number): Errors {
    const found = stepErrors(draft, s, superAdmin);
    if (!editing || !project) return found;
    const before = stepErrors(fromProject(project), s, true);
    return Object.fromEntries(
      Object.entries(found).filter(([k]) => !(k in before)),
    );
  }
  const errors = showErrors ? problems(step) : {};
  const late = losesMarks(startOf(draft), project?.inTimeStartAt, superAdmin);

  async function save(nextStep: number): Promise<PortalProject | null> {
    setSaving(true);
    setError(null);
    try {
      const body = toBody(draft, nextStep);
      // Online projects give no marks to Volunteers, so their extra marks are left as they are.
      if (canAddMarks && draft.format !== "ONLINE")
        body.extraMarks = extraOf(draft) ?? 0;
      const saved = project
        ? await api<PortalProject>(`/portal/projects/${project.id}`, {
            method: "PATCH",
            body,
          })
        : national
          ? await api<PortalProject>("/portal/national-projects", {
              method: "POST",
              body: { ...body, districtIds: draft.districtIds },
            })
          : await api<PortalProject>("/portal/projects", {
              method: "POST",
              body: { ...body, clubId: draft.clubId },
            });
      setProject(saved);
      if (!project) router.replace(`/projects/edit/?id=${saved.id}`);
      return saved;
    } catch (err) {
      setError(errorMessage(err));
      return null;
    } finally {
      setSaving(false);
    }
  }

  function placeMissing(): string | null {
    if (project) return null;
    if (national) return null;
    return draft.clubId && draft.clubId !== NATIONAL
      ? null
      : "Choose who is organising this project first.";
  }

  async function saveDraft() {
    const missing = placeMissing();
    if (missing) {
      setError(missing);
      return;
    }
    if (await save(step)) toast.success("Draft saved");
  }

  /** Super admin: saves only what changed on a project that was already sent. */
  async function saveSent() {
    for (const s of [1, 2]) {
      if (Object.keys(problems(s)).length > 0) {
        setStep(s);
        setShowErrors(true);
        setError("Some details are missing. Fill them in, then save again.");
        return;
      }
    }
    const before = toBody(fromProject(project!), 1);
    const body = Object.fromEntries(
      Object.entries(toBody(draft, 1)).filter(
        ([k, v]) => JSON.stringify(v) !== JSON.stringify(before[k]),
      ),
    );
    const extra = extraOf(draft) ?? 0;
    if (
      canAddMarks &&
      draft.format !== "ONLINE" &&
      extra !== (project!.extraMarks ?? 0)
    )
      body.extraMarks = extra;
    if (clearNotice) body.clearShortNotice = true;
    if (!Object.keys(body).length) {
      setError("Nothing changed yet.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await api(`/portal/projects/${project!.id}`, { method: "PATCH", body });
      toast.success("Project updated.");
      router.push(`/projects/view/?id=${project!.id}`);
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  function nextStep() {
    setShowErrors(true);
    if (Object.keys(problems(step)).length > 0) return;
    setShowErrors(false);
    setStep(step + 1);
    window.scrollTo({ top: 0 });
  }

  async function next() {
    setShowErrors(true);
    if (Object.keys(problems(step)).length > 0) return;
    const missing = placeMissing();
    if (missing) {
      setError(missing);
      return;
    }
    const saved = await save(step + 1);
    if (saved) {
      setShowErrors(false);
      setStep(step + 1);
      window.scrollTo({ top: 0 });
    }
  }

  async function submit() {
    for (const s of [1, 2]) {
      if (Object.keys(problems(s)).length > 0) {
        setStep(s);
        setShowErrors(true);
        setError("Some details are missing. Fill them in, then send again.");
        return;
      }
    }
    const saved = await save(4);
    if (!saved) return;
    setSaving(true);
    try {
      await api(`/portal/projects/${saved.id}/submit`, { method: "POST" });
      toast.success(
        publishes
          ? "Project published. It's now live in the volunteer app."
          : `Sent for approval. The ${approverName(saved)} will review it.`,
      );
      router.push(`/projects/view/?id=${saved.id}`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  if (!allowed) return null;
  if (loading) {
    return (
      <div className="mx-auto max-w-[900px] space-y-6">
        <Skeleton className="h-6 w-40" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }

  const revising = project && project.status !== "DRAFT";
  const clubName = national
    ? NATIONAL_ORGANISER
    : (clubs.find((c) => c.id === draft.clubId)?.name ??
      (project ? hostName(project) : undefined));

  return (
    <div className="mx-auto max-w-[900px] space-y-6">
      <Breadcrumb
        parent="Projects"
        href="/projects/"
        current={project?.title ?? "New project"}
      />
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <h1 className="text-heading-lg text-contrast">
            {editing
              ? "Edit project"
              : revising
                ? "Revise project"
                : project
                  ? "Continue project"
                  : "Create project"}
          </h1>
          <div className="flex items-center gap-3">
            {project ? <ProjectStatusBadge status={project.status} /> : null}
            {clubName ? <span className="text-body-md">{clubName}</span> : null}
          </div>
        </div>
        <Button
          variant="outline"
          onClick={() => void (editing ? saveSent() : saveDraft())}
          disabled={saving}
        >
          {revising ? "Save changes" : "Save draft"}
        </Button>
      </header>

      {editing && project ? (
        <div className="space-y-3 rounded-md bg-info-light p-4 text-body-md text-info">
          <p>
            You&apos;re editing a project that was already sent. Its status
            stays the same. If you change the time or place before it ends,
            Volunteers who are going get an alert. Marks that were already given
            don&apos;t change.
          </p>
          {project.shortNoticeMarks ? (
            <label className="flex items-center gap-2 text-contrast">
              <Checkbox
                checked={clearNotice}
                onCheckedChange={(v) => setClearNotice(v === true)}
              />
              Don&apos;t take {project.shortNoticeMarks} marks off the project
              rating for short notice
            </label>
          ) : null}
        </div>
      ) : null}

      {project?.status === "REJECTED" && project.latestReview ? (
        <div
          className="flex gap-3 rounded-md bg-error-light p-4 text-error"
          role="status"
        >
          <TriangleAlertIcon className="size-5 shrink-0" />
          <p className="text-body-md">
            The {approverName(project)} asked for changes:{" "}
            {project.latestReview.note}
          </p>
        </div>
      ) : null}

      <ol className="grid grid-cols-4 gap-2" aria-label="Steps">
        {STEPS.map((label, i) => {
          const n = i + 1;
          const done = n < step;
          return (
            <li key={label}>
              <button
                type="button"
                disabled={(!editing && n > step) || saving}
                onClick={() => setStep(n)}
                className="w-full text-left disabled:cursor-default"
                aria-current={n === step ? "step" : undefined}
              >
                <span
                  className={cn(
                    "mb-2 block h-1 rounded-full",
                    n <= step ? "bg-primary" : "bg-muted",
                  )}
                />
                <span
                  className={cn(
                    "flex items-center gap-1 text-body-sm",
                    n === step ? "font-semibold text-contrast" : "",
                  )}
                >
                  {done ? <CheckIcon className="size-4" /> : null}
                  Step {n}: {label}
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      <FormError message={error} />

      <section className="space-y-6 rounded-md border bg-card p-6">
        {step === 1 ? (
          <StepDetails
            draft={draft}
            set={set}
            errors={errors}
            clubs={clubs}
            canPickClub={!project && (nationalTeam || clubs.length > 1)}
            canPickNational={nationalTeam}
            districts={!project && national ? allDistricts : null}
          />
        ) : null}
        {step === 2 ? (
          <StepDate
            draft={draft}
            set={set}
            errors={errors}
            late={late}
            superAdmin={superAdmin}
            minuteMarks={minuteMarks}
            canAddMarks={canAddMarks}
            approver={
              publishes
                ? null
                : national
                  ? "national team"
                  : "District Director"
            }
          />
        ) : null}
        {step === 3 ? (
          <StepPartners
            draft={draft}
            set={set}
            project={project}
            canEdit={!!project && canEditPartners(user, project)}
            onPartners={(partners) =>
              setProject((p) => (p ? { ...p, partners } : p))
            }
          />
        ) : null}
        {step === 4 ? (
          <StepReview
            draft={draft}
            partners={project?.partners ?? []}
            clubName={clubName}
            national={national}
            publishes={publishes}
            late={late}
            editing={editing}
            goTo={setStep}
          />
        ) : null}
      </section>

      <div className="flex justify-between gap-3">
        <Button
          variant="outline"
          onClick={() => setStep(step - 1)}
          disabled={step === 1 || saving}
        >
          Back
        </Button>
        {step < 4 ? (
          <Button
            onClick={() => (editing ? nextStep() : void next())}
            disabled={saving}
          >
            {saving ? "Saving…" : "Next"}
          </Button>
        ) : editing ? (
          <Button onClick={() => void saveSent()} disabled={saving}>
            {saving ? "Saving…" : "Save changes"}
          </Button>
        ) : (
          <Button onClick={() => void submit()} disabled={saving}>
            {saving
              ? publishes
                ? "Publishing…"
                : "Sending…"
              : publishes
                ? "Publish project"
                : revising
                  ? "Send again for approval"
                  : "Submit for approval"}
          </Button>
        )}
      </div>
    </div>
  );
}

function FieldError({ message }: { message?: string }) {
  return message ? <p className="text-body-sm text-error">{message}</p> : null;
}

function LateWarning() {
  return (
    <p
      className="flex gap-2 rounded-sm bg-warning-light px-4 py-3 text-body-sm text-warning"
      role="status"
    >
      <TriangleAlertIcon className="size-4 shrink-0" />
      {LATE_TEXT}
    </p>
  );
}

function StepDetails({
  draft,
  set,
  errors,
  clubs,
  canPickClub,
  canPickNational,
  districts,
}: {
  draft: Draft;
  set: (p: Partial<Draft>) => void;
  errors: Errors;
  clubs: ClubListItem[];
  canPickClub: boolean;
  /** National team: can choose ZeroPlastic National Movement. */
  canPickNational: boolean;
  /** New national project: districts whose Directors help (optional). */
  districts: District[] | null;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  async function onFile(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    setUploadError(null);
    try {
      set({ coverUrl: await uploadFile("project-photos", file) });
    } catch (err) {
      setUploadError(errorMessage(err));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  return (
    <>
      <h2 className="text-heading-sm text-contrast">Project details</h2>
      {canPickClub ? (
        <div className="space-y-2">
          <Label htmlFor="project-club">Who is organising this?</Label>
          <Select
            value={draft.clubId}
            onValueChange={(v) => set({ clubId: v })}
          >
            <SelectTrigger id="project-club">
              <SelectValue placeholder="Choose the organiser" />
            </SelectTrigger>
            <SelectContent>
              {canPickNational ? (
                <SelectItem value={NATIONAL}>{NATIONAL_ORGANISER}</SelectItem>
              ) : null}
              <ClubOptions clubs={clubs} />
            </SelectContent>
          </Select>
          {draft.clubId === NATIONAL ? (
            <p className="text-body-sm text-muted-foreground">
              A project by head office, not a chapter. Volunteers in every
              university and district see it and can join.
            </p>
          ) : null}
        </div>
      ) : null}
      {districts ? (
        <div className="space-y-2">
          <Label>District Directors who help (Optional)</Label>
          <p className="text-body-sm text-muted-foreground">
            Pick districts if their District Directors help on the ground. They
            see the project and its Volunteers. The national team publishes the
            project and approves its report.
          </p>
          <div className="grid gap-2 sm:grid-cols-3">
            {districts.map((d) => (
              <label
                key={d.id}
                className="flex items-center gap-2 rounded-sm border px-3 py-2 text-body-md"
              >
                <Checkbox
                  checked={draft.districtIds.includes(d.id)}
                  onCheckedChange={(v) =>
                    set({
                      districtIds:
                        v === true
                          ? [...draft.districtIds, d.id]
                          : draft.districtIds.filter((x) => x !== d.id),
                    })
                  }
                />
                {d.name}
              </label>
            ))}
          </div>
        </div>
      ) : null}
      <div className="space-y-2">
        <Label htmlFor="project-title">Title</Label>
        <Input
          id="project-title"
          value={draft.title}
          maxLength={120}
          onChange={(e) => set({ title: e.target.value })}
          placeholder="e.g. Mount Lavinia beach cleanup"
          aria-invalid={Boolean(errors.title)}
        />
        <FieldError message={errors.title} />
      </div>
      <div className="space-y-2">
        <Label>Cover image</Label>
        <div className="flex flex-wrap items-center gap-4">
          {draft.coverUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={draft.coverUrl}
              alt="Cover"
              className="h-28 w-48 rounded-md object-cover"
            />
          ) : (
            <span className="flex h-28 w-48 items-center justify-center rounded-md border border-dashed bg-muted">
              <ImageIcon className="size-7 text-icon-subtle" />
            </span>
          )}
          <div className="space-y-1">
            <Button
              type="button"
              variant="outline"
              onClick={() => fileRef.current?.click()}
              disabled={uploading}
            >
              <UploadIcon />
              {uploading
                ? "Uploading…"
                : draft.coverUrl
                  ? "Replace image"
                  : "Upload image"}
            </Button>
            <p className="text-body-sm text-muted-foreground">
              JPG, PNG or WebP, up to 5 MB.
            </p>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            data-testid="cover-input"
            onChange={(e) => void onFile(e.target.files?.[0])}
          />
        </div>
        <FieldError message={uploadError ?? errors.coverUrl} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="project-description">Description</Label>
        <Textarea
          id="project-description"
          rows={6}
          value={draft.description}
          maxLength={5000}
          onChange={(e) => set({ description: e.target.value })}
          placeholder="What will volunteers do, and why does it matter?"
          aria-invalid={Boolean(errors.description)}
        />
        <FieldError message={errors.description} />
      </div>
      <div className="space-y-2">
        <Label>Format</Label>
        <div
          className="grid gap-3 sm:grid-cols-2"
          role="radiogroup"
          aria-label="Format"
        >
          {(["IN_PERSON", "ONLINE"] as const).map((f) => (
            <button
              key={f}
              type="button"
              role="radio"
              aria-checked={draft.format === f}
              onClick={() => set({ format: f })}
              className={cn(
                "rounded-md border p-4 text-left transition-colors",
                draft.format === f
                  ? "border-primary bg-accent"
                  : "hover:bg-accent",
              )}
            >
              <span className="block text-body-md-strong text-contrast">
                {formatLabel(f)}
              </span>
              <span className="block text-body-sm">
                {f === "IN_PERSON"
                  ? "Volunteers check in at the location."
                  : "Volunteers join with a meeting link."}
              </span>
            </button>
          ))}
        </div>
        <FieldError message={errors.format} />
      </div>
      <div className="space-y-2">
        <Label>SDG goals</Label>
        <div className="flex flex-wrap gap-2">
          {Object.entries(SDG_GOALS).map(([n, name]) => {
            const num = Number(n);
            const on = draft.sdgGoals.includes(num);
            return (
              <button
                key={n}
                type="button"
                aria-pressed={on}
                onClick={() =>
                  set({
                    sdgGoals: on
                      ? draft.sdgGoals.filter((g) => g !== num)
                      : [...draft.sdgGoals, num].sort((a, b) => a - b),
                  })
                }
                className={cn(
                  "rounded-full border px-3 py-1.5 text-body-sm transition-colors",
                  on
                    ? "border-primary bg-primary text-primary-foreground"
                    : "hover:bg-accent",
                )}
              >
                {n}. {name}
              </button>
            );
          })}
        </div>
        <FieldError message={errors.sdgGoals} />
      </div>
    </>
  );
}

function StepDate({
  draft,
  set,
  errors,
  late,
  superAdmin,
  approver,
  minuteMarks,
  canAddMarks,
}: {
  draft: Draft;
  set: (p: Partial<Draft>) => void;
  errors: Errors;
  /** Less than 7 days away: the project loses marks. */
  late: boolean;
  superAdmin: boolean;
  /** Who decides the points; null when the person publishes it themselves. */
  approver: string | null;
  /** Projects from 25 Dec 2026: 1 mark a minute, no set number. */
  minuteMarks: boolean;
  /** Super admin, national project: can add marks on top of 1 a minute. */
  canAddMarks: boolean;
}) {
  const extra = extraOf(draft);
  const minutes = Number(draft.durationMinutes);
  return (
    <>
      <h2 className="text-heading-sm text-contrast">Date and location</h2>
      <p className="flex gap-2 rounded-sm bg-muted px-4 py-3 text-body-sm">
        <InfoIcon className="size-4 shrink-0" />
        <span>
          Projects must be sent at least {MIN_DAYS_BEFORE} days before the
          event.{" "}
          {superAdmin
            ? "As super admin you can pick any date, also today, and no marks are lost."
            : `You can still pick a closer date, but the project then loses ${SHORT_NOTICE_MARKS} marks from its project rating.`}
        </span>
      </p>
      {late ? <LateWarning /> : null}
      <div className="grid gap-5 sm:grid-cols-3">
        <div className="space-y-2">
          <Label htmlFor="project-date">Date</Label>
          <Input
            id="project-date"
            type="date"
            min={superAdmin ? undefined : localDate(new Date())}
            value={draft.date}
            onChange={(e) => set({ date: e.target.value })}
            aria-invalid={Boolean(errors.date)}
          />
          <FieldError message={errors.date} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="project-time">Start time</Label>
          <Input
            id="project-time"
            type="time"
            value={draft.time}
            onChange={(e) => set({ time: e.target.value })}
            aria-invalid={Boolean(errors.time)}
          />
          <FieldError message={errors.time} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="project-duration">Duration</Label>
          <Select
            value={draft.durationMinutes}
            onValueChange={(v) => set({ durationMinutes: v })}
          >
            <SelectTrigger id="project-duration">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[...new Set([...DURATIONS, Number(draft.durationMinutes)])]
                .sort((a, b) => a - b)
                .map((m) => (
                  <SelectItem key={m} value={String(m)}>
                    {formatDuration(m)}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {draft.format === "ONLINE" ? (
        <div className="space-y-2">
          <Label htmlFor="project-meeting">Meeting link</Label>
          <Input
            id="project-meeting"
            type="url"
            value={draft.meetingUrl}
            onChange={(e) => set({ meetingUrl: e.target.value })}
            placeholder="https://meet.google.com/…"
            aria-invalid={Boolean(errors.meetingUrl)}
          />
          <p className="text-body-sm text-muted-foreground">
            Volunteers see the link after they RSVP.
          </p>
          <FieldError message={errors.meetingUrl} />
        </div>
      ) : (
        <>
          <div className="space-y-2">
            <Label htmlFor="project-location">Location</Label>
            <Input
              id="project-location"
              value={draft.locationName}
              maxLength={300}
              onChange={(e) => set({ locationName: e.target.value })}
              placeholder="e.g. Mount Lavinia Beach, near the lifeguard tower"
              aria-invalid={Boolean(errors.locationName)}
            />
            <FieldError message={errors.locationName} />
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="project-lat">Latitude</Label>
              <Input
                id="project-lat"
                inputMode="decimal"
                value={draft.latitude}
                onChange={(e) => set({ latitude: e.target.value.trim() })}
                placeholder="6.8389"
                aria-invalid={Boolean(errors.latitude)}
              />
              <FieldError message={errors.latitude} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="project-lng">Longitude</Label>
              <Input
                id="project-lng"
                inputMode="decimal"
                value={draft.longitude}
                onChange={(e) => set({ longitude: e.target.value.trim() })}
                placeholder="79.8633"
                aria-invalid={Boolean(errors.longitude)}
              />
              <FieldError message={errors.longitude} />
            </div>
          </div>
          <p className="text-body-sm text-muted-foreground">
            Tip: in Google Maps, right-click the meeting point and click the
            numbers at the top to copy them. Paste the first number as latitude
            and the second as longitude.
            {draft.latitude && draft.longitude ? (
              <>
                {" "}
                <a
                  className="text-link underline"
                  href={`https://www.google.com/maps?q=${encodeURIComponent(`${draft.latitude},${draft.longitude}`)}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Check the pin on a map
                </a>
              </>
            ) : null}
          </p>
          <div className="space-y-2">
            <Label htmlFor="project-radius">
              Check-in radius: {draft.checkInRadiusM} m
            </Label>
            <input
              id="project-radius"
              type="range"
              min={25}
              max={400}
              step={25}
              value={draft.checkInRadiusM}
              onChange={(e) => set({ checkInRadiusM: Number(e.target.value) })}
              className="w-full accent-[var(--brand)]"
            />
            <p className="text-body-sm text-muted-foreground">
              Volunteers can check in when they are this close to the pin (25 m
              to 400 m).
            </p>
          </div>
          <ExtraSites draft={draft} set={set} />
          <FinishPoint draft={draft} set={set} errors={errors} />
        </>
      )}

      <div className="space-y-2">
        <Label htmlFor="project-participants">Expected participants</Label>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            id="project-participants"
            type="number"
            min={1}
            className="w-32"
            value={draft.expectedParticipants}
            onChange={(e) => set({ expectedParticipants: e.target.value })}
            aria-invalid={Boolean(errors.expectedParticipants)}
          />
          {PARTICIPANT_CHIPS.map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => set({ expectedParticipants: String(n) })}
              className="rounded-full border px-3 py-1.5 text-body-sm hover:bg-accent"
            >
              {n}
            </button>
          ))}
        </div>
        <FieldError message={errors.expectedParticipants} />
      </div>

      {minuteMarks ? (
        <div>
          <p className="text-body-md-strong text-contrast">Marks</p>
          <p className="mt-1 text-body-sm text-muted-foreground">
            Volunteers get 1 mark for each minute they attend. The organizing
            committee also gets contribution marks when the report is approved.
            Online, only the organizing committee gets marks.
          </p>
          {canAddMarks && draft.format !== "ONLINE" ? (
            <div className="mt-4 space-y-2">
              <Label htmlFor="project-extra-marks">
                Extra marks (Optional)
              </Label>
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-body-md">{minutes} +</span>
                <Input
                  id="project-extra-marks"
                  type="number"
                  min={0}
                  max={1000}
                  className="w-32"
                  value={draft.extraMarks}
                  onChange={(e) => set({ extraMarks: e.target.value })}
                  placeholder="0"
                  aria-invalid={Boolean(errors.extraMarks)}
                />
                <span className="text-body-md" aria-live="polite">
                  ={" "}
                  <b className="text-contrast">
                    {minutes + (extra ?? 0)} marks
                  </b>{" "}
                  for the full {formatDuration(minutes)}
                </span>
              </div>
              <FieldError message={errors.extraMarks} />
              <p className="text-body-sm text-muted-foreground">
                Volunteers see the total in the app. Someone who stays for part
                of the time gets the same share of the extra marks: half the
                time, half the extra. You can change this until the report is
                approved.
              </p>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="space-y-2">
          <Label htmlFor="project-points">
            {approver ? "Suggested points (Optional)" : "Points (Optional)"}
          </Label>
          <Input
            id="project-points"
            type="number"
            min={1}
            max={10000}
            className="w-32"
            value={draft.suggestedPoints}
            onChange={(e) => set({ suggestedPoints: e.target.value })}
          />
          <p className="text-body-sm text-muted-foreground">
            Points each Volunteer gets for taking part.
            {approver ? ` The ${approver} decides the final number.` : ""} Leave
            empty for the usual 10 points an hour.
          </p>
        </div>
      )}

      <DiscoverFields draft={draft} set={set} />
    </>
  );
}

/** Trail projects (e.g. Zero Plastic Trail): check in at the start, check out at the finish. */
function FinishPoint({
  draft,
  set,
  errors,
}: {
  draft: Draft;
  set: (patch: Partial<Draft>) => void;
  errors: Errors;
}) {
  return (
    <div className="space-y-4 rounded-md border p-4">
      <div className="space-y-2">
        <p className="text-body-md-strong text-contrast">
          Do Volunteers check out at a different place from where they check in?
        </p>
        <div className="flex gap-6">
          {[
            [false, "No, same place"],
            [true, "Yes, a trail with a finish point"],
          ].map(([value, label]) => (
            <label
              key={String(value)}
              className="flex items-center gap-2 text-body-md"
            >
              <input
                type="radio"
                name="separate-check-out"
                checked={draft.separateCheckOut === value}
                onChange={() => set({ separateCheckOut: value as boolean })}
                className="accent-[var(--brand)]"
              />
              {label as string}
            </label>
          ))}
        </div>
        <p className="text-body-sm text-muted-foreground">
          For trails like the Zero Plastic Trail: Volunteers check in at the
          start (the location above) and check out at the finish. Points count
          from check-in to check-out.
        </p>
      </div>
      {draft.separateCheckOut ? (
        <>
          <div className="space-y-2">
            <Label htmlFor="finish-name">Finish point</Label>
            <Input
              id="finish-name"
              value={draft.checkOutLocationName}
              maxLength={300}
              onChange={(e) => set({ checkOutLocationName: e.target.value })}
              placeholder="e.g. Mount Lavinia Beach, lifeguard tower"
              aria-invalid={Boolean(errors.checkOutLocationName)}
            />
            <FieldError message={errors.checkOutLocationName} />
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="finish-lat">Finish latitude</Label>
              <Input
                id="finish-lat"
                inputMode="decimal"
                value={draft.checkOutLatitude}
                onChange={(e) =>
                  set({ checkOutLatitude: e.target.value.trim() })
                }
                aria-invalid={Boolean(errors.checkOutLatitude)}
              />
              <FieldError message={errors.checkOutLatitude} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="finish-lng">Finish longitude</Label>
              <Input
                id="finish-lng"
                inputMode="decimal"
                value={draft.checkOutLongitude}
                onChange={(e) =>
                  set({ checkOutLongitude: e.target.value.trim() })
                }
                aria-invalid={Boolean(errors.checkOutLongitude)}
              />
              <FieldError message={errors.checkOutLongitude} />
            </div>
          </div>
          {draft.checkOutLatitude && draft.checkOutLongitude ? (
            <a
              className="text-body-sm text-link underline"
              href={`https://www.google.com/maps?q=${encodeURIComponent(`${draft.checkOutLatitude},${draft.checkOutLongitude}`)}`}
              target="_blank"
              rel="noreferrer"
            >
              Check the finish pin on a map
            </a>
          ) : null}
          <div className="space-y-2">
            <Label htmlFor="finish-radius">
              Check-out radius: {draft.checkOutRadiusM} m
            </Label>
            <input
              id="finish-radius"
              type="range"
              min={25}
              max={400}
              step={25}
              value={draft.checkOutRadiusM}
              onChange={(e) => set({ checkOutRadiusM: Number(e.target.value) })}
              className="w-full accent-[var(--brand)]"
            />
            <p className="text-body-sm text-muted-foreground">
              Volunteers can only check out this close to the finish pin. If
              someone can&apos;t (for example their phone died), mark them as
              finished with Fix attendance in the report.
            </p>
          </div>
        </>
      ) : null}
    </div>
  );
}

function ExtraSites({
  draft,
  set,
}: {
  draft: Draft;
  set: (p: Partial<Draft>) => void;
}) {
  const update = (i: number, patch: Partial<SiteDraft>) =>
    set({
      sites: draft.sites.map((x, j) => (j === i ? { ...x, ...patch } : x)),
    });
  return (
    <div className="space-y-3 rounded-md border p-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-body-md font-medium text-contrast">
            More check-in points (Optional)
          </p>
          <p className="text-body-sm text-muted-foreground">
            For a project held at several places. Volunteers check in at the
            nearest point.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={draft.sites.length >= 20}
          onClick={() =>
            set({
              sites: [
                ...draft.sites,
                { name: "", latitude: "", longitude: "", checkInRadiusM: 100 },
              ],
            })
          }
        >
          Add check-in point
        </Button>
      </div>
      {draft.sites.map((x, i) => (
        <div key={i} className="space-y-3 rounded-sm bg-muted p-3">
          <div className="flex items-end gap-3">
            <div className="flex-1 space-y-2">
              <Label htmlFor={`site-name-${i}`}>Place name</Label>
              <Input
                id={`site-name-${i}`}
                value={x.name}
                maxLength={200}
                onChange={(e) => update(i, { name: e.target.value })}
                placeholder="e.g. Negombo beach, main entrance"
              />
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Remove check-in point ${i + 1}`}
              onClick={() =>
                set({ sites: draft.sites.filter((_, j) => j !== i) })
              }
            >
              <Trash2Icon />
            </Button>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor={`site-lat-${i}`}>Latitude</Label>
              <Input
                id={`site-lat-${i}`}
                inputMode="decimal"
                value={x.latitude}
                onChange={(e) => update(i, { latitude: e.target.value.trim() })}
                aria-invalid={x.latitude !== "" && !coordOk(x.latitude)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor={`site-lng-${i}`}>Longitude</Label>
              <Input
                id={`site-lng-${i}`}
                inputMode="decimal"
                value={x.longitude}
                onChange={(e) =>
                  update(i, { longitude: e.target.value.trim() })
                }
                aria-invalid={x.longitude !== "" && !coordOk(x.longitude)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor={`site-radius-${i}`}>
                Radius: {x.checkInRadiusM} m
              </Label>
              <input
                id={`site-radius-${i}`}
                type="range"
                min={25}
                max={400}
                step={25}
                value={x.checkInRadiusM}
                onChange={(e) =>
                  update(i, { checkInRadiusM: Number(e.target.value) })
                }
                className="w-full accent-[var(--brand)]"
              />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function StepPartners({
  draft,
  set,
  project,
  canEdit,
  onPartners,
}: {
  draft: Draft;
  set: (p: Partial<Draft>) => void;
  /** Saved by now: every step before this one saves it. */
  project: PortalProject | null;
  canEdit: boolean;
  onPartners: (partners: PortalProject["partners"]) => void;
}) {
  const docRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  async function onDoc(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    setUploadError(null);
    try {
      const url = await uploadFile("project-flyers", file);
      set({
        documents: [
          ...draft.documents,
          { fileName: file.name.slice(0, 200), url },
        ],
      });
    } catch (err) {
      setUploadError(errorMessage(err));
    } finally {
      setUploading(false);
      if (docRef.current) docRef.current.value = "";
    }
  }

  return (
    <>
      <h2 className="text-heading-sm text-contrast">
        Partners and documents (Optional)
      </h2>
      <p className="flex gap-2 rounded-sm bg-warning-light px-4 py-3 text-body-sm text-warning">
        <TriangleAlertIcon className="size-4 shrink-0" />
        Projects with tobacco or alcohol brands as partners are rejected.
      </p>
      {project ? (
        <div className="space-y-2">
          <PartnersCard
            project={project}
            canEdit={canEdit}
            onChanged={() =>
              void api<PortalProject>(`/portal/projects/${project.id}`)
                .then((p) => onPartners(p.partners))
                .catch((err) => toast.error(errorMessage(err)))
            }
          />
          <p className="text-body-sm text-muted-foreground">
            {canEdit
              ? "Changes to partners are saved straight away."
              : "Only the club's President or above can change partners."}
          </p>
        </div>
      ) : null}
      <div className="space-y-3">
        <Label>Documents (Optional)</Label>
        {draft.documents.map((d, i) => (
          <div
            key={d.url}
            className="flex items-center gap-3 rounded-md border px-4 py-2"
          >
            <FileTextIcon className="size-5 text-icon-subtle" />
            <a
              href={d.url}
              target="_blank"
              rel="noreferrer"
              className="flex-1 truncate text-body-md text-link hover:underline"
            >
              {d.fileName}
            </a>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Remove ${d.fileName}`}
              onClick={() =>
                set({ documents: draft.documents.filter((_, j) => j !== i) })
              }
            >
              <Trash2Icon />
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => docRef.current?.click()}
          disabled={uploading || draft.documents.length >= 10}
        >
          <UploadIcon />
          {uploading ? "Uploading…" : "Upload document"}
        </Button>
        <p className="text-body-sm text-muted-foreground">
          PDF or image, up to 5 MB. For example a permit, or a letter from the
          venue.
        </p>
        <input
          ref={docRef}
          type="file"
          accept="application/pdf,image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={(e) => void onDoc(e.target.files?.[0])}
        />
        <FieldError message={uploadError ?? undefined} />
      </div>
    </>
  );
}

function StepReview({
  draft,
  partners,
  clubName,
  national,
  publishes,
  late,
  editing,
  goTo,
}: {
  draft: Draft;
  partners: PortalProject["partners"];
  clubName?: string;
  national: boolean;
  /** The national team publishes its own project: no approval step. */
  publishes: boolean;
  late: boolean;
  editing: boolean;
  goTo: (s: number) => void;
}) {
  const startIso =
    draft.date && draft.time
      ? new Date(`${draft.date}T${draft.time}`).toISOString()
      : null;
  return (
    <>
      <h2 className="text-heading-sm text-contrast">Review and submit</h2>
      <SummaryCard title="Details" onEdit={() => goTo(1)}>
        {draft.coverUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={draft.coverUrl}
            alt=""
            className="col-span-2 mb-3 h-36 w-full rounded-md object-cover"
          />
        ) : null}
        <Row label="Title">{draft.title || "—"}</Row>
        <Row label="Organised by">{clubName ?? "—"}</Row>
        <Row label="Format">{formatLabel(draft.format || null)}</Row>
        <Row label="SDG goals">
          {draft.sdgGoals.map((g) => `${g}. ${SDG_GOALS[g]}`).join(", ") || "—"}
        </Row>
        <Row label="Description">{draft.description || "—"}</Row>
      </SummaryCard>
      <SummaryCard title="Date and location" onEdit={() => goTo(2)}>
        <Row label="When">{formatDateTime(startIso)}</Row>
        <Row label="Duration">
          {formatDuration(Number(draft.durationMinutes))}
        </Row>
        {draft.format === "ONLINE" ? (
          <Row label="Meeting link">{draft.meetingUrl || "—"}</Row>
        ) : (
          <>
            <Row label="Location">{draft.locationName || "—"}</Row>
            <Row label="Pin">
              {draft.latitude && draft.longitude
                ? `${draft.latitude}, ${draft.longitude}`
                : "—"}
            </Row>
            <Row label="Check-in radius">{draft.checkInRadiusM} m</Row>
            <Row label="Check-out">
              {draft.separateCheckOut
                ? `At the finish: ${draft.checkOutLocationName || "—"} (${draft.checkOutLatitude || "?"}, ${draft.checkOutLongitude || "?"}, ${draft.checkOutRadiusM} m)`
                : "Same place as check-in"}
            </Row>
          </>
        )}
        <Row label="Expected">
          {draft.expectedParticipants
            ? `${draft.expectedParticipants} volunteers`
            : "—"}
        </Row>
        {national && draft.format !== "ONLINE" && extraOf(draft) ? (
          <Row label="Marks">
            {Number(draft.durationMinutes) + extraOf(draft)!} for the full time
            ({draft.durationMinutes} + {extraOf(draft)} extra)
          </Row>
        ) : null}
      </SummaryCard>
      <SummaryCard title="Partners and documents" onEdit={() => goTo(3)}>
        <Row label="Partners">
          {partners
            .filter((l) => l.status !== "REJECTED")
            .map((l) => l.name)
            .join(", ") || "None"}
        </Row>
        <Row label="Documents">
          {draft.documents.map((d) => d.fileName).join(", ") || "None"}
        </Row>
      </SummaryCard>
      <VolunteerPreview
        draft={draft}
        startIso={startIso}
        organiser={national ? clubName : undefined}
      />
      {late ? <LateWarning /> : null}
      {editing ? null : (
        <div className="rounded-md bg-info-light p-4 text-body-md text-info">
          <p className="font-semibold">What happens next</p>
          <p className="mt-1">
            {publishes
              ? "The project goes live in the app as soon as you publish it. Volunteers in every chapter and district get a notification and can RSVP."
              : `${national ? "The national team" : "Your District Director"} reviews the project. You'll get the result in the portal and by email. Once approved, Volunteers can see it in the app.`}
          </p>
        </div>
      )}
    </>
  );
}

/** Create Project 7: how the project card will look in the Volunteer app once approved. */
function VolunteerPreview({
  draft,
  startIso,
  organiser,
}: {
  draft: Draft;
  startIso: string | null;
  /** Shown on the card for projects by ZeroPlastic National Movement. */
  organiser?: string;
}) {
  const when = startIso
    ? new Date(startIso).toLocaleString("en-GB", {
        weekday: "short",
        day: "numeric",
        month: "short",
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
      })
    : "Date to be set";
  return (
    <div className="rounded-md border p-4">
      <h3 className="text-body-md-strong text-contrast">Volunteer preview</h3>
      <p className="mt-1 text-body-sm text-muted-foreground">
        How this project will look in the volunteer app once it&apos;s live.
      </p>
      <div className="mx-auto mt-4 w-full max-w-[320px] overflow-hidden rounded-xl border bg-card shadow-sm">
        {draft.coverUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={draft.coverUrl}
            alt=""
            className="h-36 w-full object-cover"
          />
        ) : (
          <div className="h-36 w-full bg-muted" />
        )}
        <div className="space-y-1.5 p-4">
          <p className="text-body-md-strong text-contrast">
            {draft.title || "Project title"}
          </p>
          {organiser ? (
            <p className="text-body-sm text-contrast">
              Organised by {organiser}
            </p>
          ) : null}
          <p className="text-body-sm text-muted-foreground">
            {when.replace(",", " ·")}
          </p>
          <p className="text-body-sm text-muted-foreground">
            {draft.format === "ONLINE"
              ? "Online"
              : draft.locationName || "Location"}
          </p>
          {draft.sdgGoals.length ? (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {draft.sdgGoals.map((g) => (
                <span
                  key={g}
                  className="rounded-full bg-muted px-2 py-0.5 text-body-sm text-contrast"
                >
                  SDG {g}
                </span>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function SummaryCard({
  title,
  onEdit,
  children,
}: {
  title: string;
  onEdit: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-md border p-4">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-body-md-strong text-contrast">{title}</h3>
        <Button variant="link" size="sm" onClick={onEdit}>
          Edit
        </Button>
      </div>
      <dl className="grid grid-cols-[140px_1fr] gap-x-4 gap-y-2 text-body-md">
        {children}
      </dl>
    </div>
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
      <dd className="min-w-0 break-words whitespace-pre-line text-contrast">
        {children}
      </dd>
    </>
  );
}
