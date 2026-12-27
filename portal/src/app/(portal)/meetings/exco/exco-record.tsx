"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeftIcon } from "lucide-react";
import { toast } from "sonner";
import { FormError } from "@/components/form-error";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { canSeeVolunteers, districtIds, isNational } from "@/lib/access";
import { api, errorMessage } from "@/lib/api";
import { useClubSide } from "@/lib/club-side";
import { useAuth } from "@/lib/auth";
import {
  ALL_DISTRICTS,
  type ExcoClubRecord,
  type ExcoMeeting,
  type MeetingStatus,
  StatusPill,
  latestMeetingDate,
  meetingDate,
  recentDates,
} from "@/lib/meetings";
import { cn } from "@/lib/utils";

const NOBODY = "__nobody__";

export function ExcoRecord() {
  const { user } = useAuth();
  const { on, addTo } = useClubSide();
  const router = useRouter();
  const params = useSearchParams();
  const date = params.get("date") || latestMeetingDate("EXCO");
  // Whoever looks after several districts starts with all of them in one list.
  const several = user
    ? on && (isNational(user) || districtIds(user).length > 1)
    : false;
  const districtId =
    params.get("districtId") ?? (several ? ALL_DISTRICTS : null);
  const clubParam = params.get("clubId");
  const [meeting, setMeeting] = useState<ExcoMeeting | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const allowed = user ? canSeeVolunteers(user) : false;

  useEffect(() => {
    if (user && !allowed) router.replace("/dashboard/");
  }, [user, allowed, router]);

  useEffect(() => {
    if (!allowed) return;
    const qs = addTo(new URLSearchParams());
    if (districtId) qs.set("districtId", districtId);
    api<ExcoMeeting>(`/portal/meetings/exco/${date}?${qs}`)
      .then((m) => {
        setMeeting(m);
        setError(null);
      })
      .catch((err) => setError(errorMessage(err)));
  }, [allowed, date, districtId, tick, addTo]);

  function go(next: Record<string, string>) {
    const qs = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(next)) qs.set(k, v);
    router.replace(`/meetings/exco/?${qs}`);
  }

  if (!allowed) return null;
  const clubId =
    meeting?.chapters.find((c) => c.clubId === clubParam)?.clubId ??
    meeting?.chapters[0]?.clubId ??
    null;

  function saved(nextAfter: boolean) {
    setTick((t) => t + 1);
    if (!nextAfter || !meeting) return;
    const i = meeting.chapters.findIndex((c) => c.clubId === clubId);
    const next = meeting.chapters.slice(i + 1).find((c) => c.canRecord);
    if (next) go({ clubId: next.clubId });
  }

  return (
    <div className="mx-auto max-w-[1100px] space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link
            href={`/meetings/?type=EXCO${districtId ? `&districtId=${districtId}` : ""}`}
            className="inline-flex items-center gap-1 text-body-sm text-subtle"
          >
            <ArrowLeftIcon className="size-3.5" /> Meetings
          </Link>
          <h1 className="mt-1 text-heading-lg text-contrast">
            Exco meeting · {meetingDate(date, true)}
          </h1>
          <p className="mt-1 text-body-md text-muted-foreground">
            Pick a chapter, tick who came, and save. The chapter&apos;s result
            is worked out for you.
            {meeting?.district ? ` ${meeting.district.name} district.` : ""}
          </p>
        </div>
        <div className="w-[230px]">
          <Select value={date} onValueChange={(v) => go({ date: v })}>
            <SelectTrigger aria-label="Meeting date">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[...new Set([date, ...recentDates(latestMeetingDate("EXCO"))])]
                .sort()
                .reverse()
                .map((d) => (
                  <SelectItem key={d} value={d}>
                    {meetingDate(d)}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <FormError message={error} />

      {!meeting ? (
        error ? null : (
          <Skeleton className="h-96 w-full" />
        )
      ) : !meeting.chapters.length ? (
        <p className="rounded-md border bg-card px-6 py-12 text-center text-body-md text-muted-foreground">
          No chapters to record.
        </p>
      ) : (
        <div className="flex flex-wrap items-start gap-6">
          <nav
            aria-label="Chapters"
            className="min-w-[260px] flex-[1_1_280px] overflow-hidden rounded-md border bg-card"
          >
            <p className="border-b px-4 py-3 text-body-sm-strong text-contrast">
              Chapters ({meeting.chapters.filter((c) => c.status).length} of{" "}
              {meeting.chapters.length} recorded)
            </p>
            <ul>
              {meeting.chapters.map((c) => (
                <li key={c.clubId}>
                  <button
                    type="button"
                    onClick={() => go({ clubId: c.clubId })}
                    aria-current={c.clubId === clubId ? "true" : undefined}
                    className={cn(
                      "flex min-h-[52px] w-full items-center justify-between gap-2 border-b px-4 py-3 text-left",
                      c.clubId === clubId
                        ? "bg-accent shadow-[inset_3px_0_0_var(--contrast)]"
                        : "hover:bg-muted",
                    )}
                  >
                    <span className="text-body-md-strong text-contrast">
                      {c.name}
                      {meeting.district ? null : (
                        <span className="block text-body-sm font-normal text-muted-foreground">
                          {c.district}
                        </span>
                      )}
                    </span>
                    <StatusPill status={c.status} />
                  </button>
                </li>
              ))}
            </ul>
          </nav>
          {clubId ? (
            <ClubForm
              key={`${clubId}-${date}`}
              date={date}
              clubId={clubId}
              onSaved={saved}
            />
          ) : null}
        </div>
      )}
    </div>
  );
}

function workOut(
  r: ExcoClubRecord,
  present: Set<string>,
  rep: string,
  excused: boolean,
): MeetingStatus | "NEED_REP" | null {
  const president = r.people.find((p) => p.isPresident);
  if (president && present.has(president.userId)) return "PRESENT";
  if (rep) return "REPRESENTED";
  if (present.size) return "NEED_REP";
  return excused ? "EXCUSED" : "ABSENT";
}

function ClubForm({
  date,
  clubId,
  onSaved,
}: {
  date: string;
  clubId: string;
  onSaved: (next: boolean) => void;
}) {
  const [r, setR] = useState<ExcoClubRecord | null>(null);
  const [present, setPresent] = useState<Set<string>>(new Set());
  const [rep, setRep] = useState("");
  const [excused, setExcused] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api<ExcoClubRecord>(`/portal/meetings/exco/${date}/clubs/${clubId}`)
      .then((data) => {
        setR(data);
        const repId = data.record?.representativeUserId ?? "";
        setPresent(
          new Set(data.people.filter((p) => p.present).map((p) => p.userId)),
        );
        setRep(repId);
        setExcused(data.record?.status === "EXCUSED");
        setNote(data.record?.note ?? "");
      })
      .catch((err) => setError(errorMessage(err)));
  }, [date, clubId]);

  if (!r) {
    return (
      <div className="flex-[2_1_460px]">
        <FormError message={error} />
        {error ? null : <Skeleton className="h-96 w-full" />}
      </div>
    );
  }

  const president = r.people.find((p) => p.isPresident);
  const presidentCame = !!president && present.has(president.userId);
  const status = workOut(r, present, presidentCame ? "" : rep, excused);
  const readOnly = !r.canRecord;
  const repOptions = [
    ...r.people
      .filter((p) => !p.isPresident)
      .map((p) => ({ id: p.userId, label: `${p.name} · ${p.title}` })),
    ...r.volunteers
      .filter((v) => !r.people.some((p) => p.userId === v.userId))
      .map((v) => ({ id: v.userId, label: `${v.name} · Volunteer` })),
  ];

  function toggle(id: string) {
    const next = new Set(present);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    if (!next.has(rep) && r!.people.some((p) => p.userId === rep)) setRep("");
    setPresent(next);
  }

  async function save(nextAfter: boolean) {
    setSaving(true);
    setError(null);
    try {
      const body = {
        presentUserIds: [...present].filter((id) =>
          r!.people.some((p) => p.userId === id),
        ),
        representativeUserId: presidentCame ? null : rep || null,
        excused: status === "EXCUSED",
        note: note.trim() || null,
      };
      await api(`/portal/meetings/exco/${date}/clubs/${clubId}`, {
        method: "PUT",
        body,
      });
      toast.success(`Saved for ${r!.club.name}`);
      onSaved(nextAfter);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="flex min-w-0 flex-[2_1_460px] flex-col gap-5 rounded-md border bg-card p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-heading-md text-contrast">{r.club.name}</h2>
          <p className="mt-1 text-body-sm text-muted-foreground">
            Exco and board, {r.term} term
            {r.record?.recordedBy
              ? ` · last saved by ${r.record.recordedBy}`
              : ""}
          </p>
        </div>
        <div className="text-right">
          <p className="text-body-sm text-muted-foreground">Result</p>
          {status === "NEED_REP" ? (
            <span className="text-body-sm-strong text-error">
              Pick who replaced the President
            </span>
          ) : (
            <StatusPill status={status} />
          )}
        </div>
      </div>

      {readOnly ? (
        <div
          data-slot="alert"
          data-tone="info"
          className="rounded-md px-4 py-3 text-body-md"
        >
          {r.record
            ? `You can view this record. The chapter's Coordinator can change it for ${r.editDays} days after the meeting; after that, the District Director.`
            : "Only the chapter's Coordinator or the District Director records attendance."}
        </div>
      ) : null}

      <fieldset disabled={readOnly}>
        <legend className="mb-2 text-body-md-strong text-contrast">
          Who attended?
        </legend>
        {r.people.length ? (
          <ul className="overflow-hidden rounded-md border">
            {r.people.map((p) => (
              <li key={p.userId} className="border-b last:border-b-0">
                <label className="flex min-h-[52px] cursor-pointer items-center gap-4 px-4 py-3">
                  <Checkbox
                    checked={present.has(p.userId)}
                    onCheckedChange={() => toggle(p.userId)}
                    disabled={readOnly}
                  />
                  <span className="flex-1">
                    <span className="block text-body-md-strong text-contrast">
                      {p.name}
                    </span>
                    <span className="text-body-sm text-muted-foreground">
                      {p.title}
                    </span>
                  </span>
                  {p.isPresident ? (
                    <span className="text-body-sm-strong text-contrast">
                      President
                    </span>
                  ) : rep === p.userId && !presidentCame ? (
                    <StatusPill status="REPRESENTED" className="normal-case" />
                  ) : null}
                </label>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-md border px-4 py-3 text-body-md text-muted-foreground">
            No Exco or board appointed for {r.term} yet. Appoint them on{" "}
            <Link
              href={`/exco/?clubId=${r.club.id}`}
              className="text-link underline"
            >
              Exco and board
            </Link>
            . You can still record who stood in for the chapter below.
          </p>
        )}
        {r.people.length && !president ? (
          <p className="mt-2 text-body-sm text-warning">
            No President is on record for {r.term}, so whoever attends is
            recorded as the chapter&apos;s representative.
          </p>
        ) : null}
      </fieldset>

      {!presidentCame ? (
        <div className="flex flex-col gap-2 rounded-md bg-accent p-4">
          <label htmlFor="rep" className="text-body-md-strong text-contrast">
            {president
              ? "The President was absent. Who replaced the President?"
              : "Who represented the chapter?"}
          </label>
          <Select
            value={rep || NOBODY}
            disabled={readOnly}
            onValueChange={(v) => {
              const id = v === NOBODY ? "" : v;
              const next = new Set(present);
              if (rep && rep !== id && !r.people.some((p) => p.userId === rep))
                next.delete(rep);
              if (id && r.people.some((p) => p.userId === id)) next.add(id);
              setPresent(next);
              setRep(id);
            }}
          >
            <SelectTrigger id="rep">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NOBODY}>
                Nobody replaced the President
              </SelectItem>
              {repOptions.map((o) => (
                <SelectItem key={o.id} value={o.id}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-body-sm text-muted-foreground">
            Any Volunteer of this chapter can stand in. They are marked as
            attending, and it is recorded against them.
          </p>
        </div>
      ) : null}

      {status === "ABSENT" || status === "EXCUSED" ? (
        <label className="flex min-h-[44px] items-center gap-3 text-body-md">
          <Checkbox
            checked={excused}
            disabled={readOnly}
            onCheckedChange={(v) => setExcused(v === true)}
          />
          Apologies sent (Excused, still counts as absent). Add the reason in
          the note.
        </label>
      ) : null}

      <div className="flex flex-col gap-1.5">
        <label htmlFor="note" className="text-body-md-strong text-contrast">
          Note{" "}
          <span className="font-normal text-muted-foreground">
            {excused ? "(required)" : "(optional)"}
          </span>
        </label>
        <Input
          id="note"
          value={note}
          disabled={readOnly}
          maxLength={500}
          onChange={(e) => setNote(e.target.value)}
          placeholder="e.g. President at an exam, Secretary gave the update"
        />
      </div>

      <FormError message={error} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-body-sm text-muted-foreground">
          Every save is kept in the audit log.
        </span>
        <span className="flex flex-wrap gap-3">
          <Button asChild variant="outline">
            <Link href={`/meetings/club/?id=${r.club.id}`}>Chapter record</Link>
          </Button>
          {!readOnly ? (
            <>
              <Button
                variant="outline"
                disabled={saving || status === "NEED_REP"}
                onClick={() => void save(false)}
              >
                Save
              </Button>
              <Button
                disabled={saving || status === "NEED_REP"}
                onClick={() => void save(true)}
              >
                Save and next chapter
              </Button>
            </>
          ) : null}
        </span>
      </div>
    </section>
  );
}
