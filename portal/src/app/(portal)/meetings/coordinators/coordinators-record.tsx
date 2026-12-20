"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeftIcon } from "lucide-react";
import { toast } from "sonner";
import { FormError } from "@/components/form-error";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { canSeeVolunteers } from "@/lib/access";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import {
  type CoordinatorsMeeting,
  type MeetingStatus,
  StatusPill,
  latestMeetingDate,
  meetingDate,
  recentDates,
} from "@/lib/meetings";

type Mark = "PRESENT" | "EXCUSED" | "ABSENT";
const CHOICES: { value: Mark; label: string; on: string }[] = [
  { value: "PRESENT", label: "Present", on: "bg-success-light text-success" },
  { value: "EXCUSED", label: "Excused", on: "bg-warning-light text-warning" },
  { value: "ABSENT", label: "Absent", on: "bg-error-light text-error" },
];

export function CoordinatorsRecord() {
  const { user } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const date = params.get("date") || latestMeetingDate("COORDINATORS");
  const districtId = params.get("districtId");
  const [data, setData] = useState<CoordinatorsMeeting | null>(null);
  const [marks, setMarks] = useState<Record<string, MeetingStatus | null>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const allowed = user ? canSeeVolunteers(user) : false;

  useEffect(() => {
    if (user && !allowed) router.replace("/dashboard/");
  }, [user, allowed, router]);

  useEffect(() => {
    if (!allowed) return;
    const qs = districtId ? `?districtId=${districtId}` : "";
    api<CoordinatorsMeeting>(`/portal/meetings/coordinators/${date}${qs}`)
      .then((d) => {
        setData(d);
        setMarks(
          Object.fromEntries(
            d.coordinators.map((c) => [c.portalUserId, c.status]),
          ),
        );
        setNotes(
          Object.fromEntries(
            d.coordinators.map((c) => [c.portalUserId, c.note ?? ""]),
          ),
        );
        setError(null);
      })
      .catch((err) => setError(errorMessage(err)));
  }, [allowed, date, districtId]);

  if (!allowed) return null;
  const marked = data
    ? data.coordinators.filter((c) => marks[c.portalUserId]).length
    : 0;
  const presentCount = Object.values(marks).filter(
    (m) => m === "PRESENT",
  ).length;

  async function save() {
    if (!data) return;
    setSaving(true);
    setError(null);
    try {
      const entries = data.coordinators
        .filter((c) => marks[c.portalUserId])
        .map((c) => ({
          portalUserId: c.portalUserId,
          status: marks[c.portalUserId],
          note: notes[c.portalUserId]?.trim() || null,
        }));
      const d = await api<CoordinatorsMeeting>(
        `/portal/meetings/coordinators/${date}`,
        {
          method: "PUT",
          body: { districtId: data.district.id, entries },
        },
      );
      setData(d);
      toast.success("Coordinators attendance saved");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-[1000px] space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link
            href={`/meetings/?type=COORDINATORS${districtId ? `&districtId=${districtId}` : ""}`}
            className="inline-flex items-center gap-1 text-body-sm text-subtle"
          >
            <ArrowLeftIcon className="size-3.5" /> Meetings
          </Link>
          <h1 className="mt-1 text-heading-lg text-contrast">
            Coordinators meeting · {meetingDate(date, true)}
          </h1>
          <p className="mt-1 text-body-md text-muted-foreground">
            Recorded by a District Director
            {data ? ` of ${data.district.name}` : ""}. Every Coordinator in the
            district is listed.
          </p>
        </div>
        <div className="w-[230px]">
          <Select
            value={date}
            onValueChange={(v) => {
              const qs = new URLSearchParams(params.toString());
              qs.set("date", v);
              router.replace(`/meetings/coordinators/?${qs}`);
            }}
          >
            <SelectTrigger aria-label="Meeting date">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[
                ...new Set([
                  date,
                  ...recentDates(latestMeetingDate("COORDINATORS")),
                ]),
              ]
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

      {!data ? (
        error ? null : (
          <Skeleton className="h-72 w-full" />
        )
      ) : (
        <section className="overflow-hidden rounded-md border bg-card">
          {!data.canRecord ? (
            <div
              data-slot="alert"
              data-tone="info"
              className="m-5 rounded-md px-4 py-3 text-body-md"
            >
              Only a District Director records the Coordinators meeting.
            </div>
          ) : null}
          {data.coordinators.length ? (
            <ul>
              {data.coordinators.map((c) => {
                const mark = marks[c.portalUserId];
                return (
                  <li
                    key={c.portalUserId}
                    className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4"
                  >
                    <div className="min-w-[200px] flex-1">
                      <p className="text-body-md-strong text-contrast">
                        {c.name}
                      </p>
                      <p className="text-body-sm text-muted-foreground">
                        {c.chapters.join(", ")}
                      </p>
                    </div>
                    {data.canRecord ? (
                      <>
                        {mark === "EXCUSED" ? (
                          <Input
                            aria-label={`Reason ${c.name} was excused`}
                            className="max-w-[240px]"
                            placeholder="Reason (optional)"
                            value={notes[c.portalUserId] ?? ""}
                            onChange={(e) =>
                              setNotes({
                                ...notes,
                                [c.portalUserId]: e.target.value,
                              })
                            }
                          />
                        ) : null}
                        <div
                          role="radiogroup"
                          aria-label={c.name}
                          className="flex gap-1 rounded-md border bg-muted p-1"
                        >
                          {CHOICES.map((ch) => (
                            <button
                              key={ch.value}
                              type="button"
                              role="radio"
                              aria-checked={mark === ch.value}
                              onClick={() =>
                                setMarks({
                                  ...marks,
                                  [c.portalUserId]: ch.value,
                                })
                              }
                              className={`min-h-[40px] rounded-sm px-3.5 text-body-sm-strong ${
                                mark === ch.value
                                  ? ch.on
                                  : "text-foreground hover:bg-card"
                              }`}
                            >
                              {ch.label}
                            </button>
                          ))}
                        </div>
                      </>
                    ) : (
                      <StatusPill status={c.status} />
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="px-5 py-10 text-center text-body-md text-muted-foreground">
              This district has no Coordinators yet.
            </p>
          )}
          {data.canRecord && data.coordinators.length ? (
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
              <span className="text-body-md">
                {presentCount} of {data.coordinators.length} present
                {marked < data.coordinators.length
                  ? ` · ${data.coordinators.length - marked} not marked yet`
                  : ""}
              </span>
              <Button disabled={saving || !marked} onClick={() => void save()}>
                Save attendance
              </Button>
            </div>
          ) : null}
        </section>
      )}
    </div>
  );
}
