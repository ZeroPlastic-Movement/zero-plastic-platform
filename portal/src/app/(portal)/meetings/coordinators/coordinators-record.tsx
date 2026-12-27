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
import { canSeeVolunteers, districtIds, isNational } from "@/lib/access";
import { api, errorMessage } from "@/lib/api";
import { useClubSide } from "@/lib/club-side";
import { useAuth } from "@/lib/auth";
import {
  ALL_DISTRICTS,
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

/** A Coordinator of two districts has a row, and a record, in each. */
const rowKey = (c: { districtId: string; portalUserId: string }) =>
  `${c.districtId}:${c.portalUserId}`;

export function CoordinatorsRecord() {
  const { user } = useAuth();
  const { on, side, addTo } = useClubSide();
  const router = useRouter();
  const params = useSearchParams();
  const date = params.get("date") || latestMeetingDate("COORDINATORS");
  // Whoever looks after several districts starts with all of them in one list.
  const several = user
    ? on && (isNational(user) || districtIds(user).length > 1)
    : false;
  const districtId =
    params.get("districtId") ?? (several ? ALL_DISTRICTS : null);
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
    const qs = addTo(new URLSearchParams());
    if (districtId) qs.set("districtId", districtId);
    api<CoordinatorsMeeting>(`/portal/meetings/coordinators/${date}?${qs}`)
      .then((d) => {
        setData(d);
        setMarks(
          Object.fromEntries(
            d.coordinators.map((c) => [rowKey(c), c.status]),
          ),
        );
        setNotes(
          Object.fromEntries(
            d.coordinators.map((c) => [rowKey(c), c.note ?? ""]),
          ),
        );
        setError(null);
      })
      .catch((err) => setError(errorMessage(err)));
  }, [allowed, date, districtId, addTo]);

  if (!allowed) return null;
  const marked = data
    ? data.coordinators.filter((c) => marks[rowKey(c)]).length
    : 0;
  const presentCount = Object.values(marks).filter(
    (m) => m === "PRESENT",
  ).length;

  async function save() {
    if (!data) return;
    setSaving(true);
    setError(null);
    try {
      // Each district keeps its own meeting record.
      const marked = data.coordinators.filter((c) => marks[rowKey(c)]);
      for (const id of new Set(marked.map((c) => c.districtId))) {
        await api(`/portal/meetings/coordinators/${date}`, {
          method: "PUT",
          body: {
            districtId: id,
            entries: marked
              .filter((c) => c.districtId === id)
              .map((c) => ({
                portalUserId: c.portalUserId,
                status: marks[rowKey(c)],
                note: notes[rowKey(c)]?.trim() || null,
              })),
          },
        });
      }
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
            {data?.district ? ` of ${data.district.name}` : ""}. Every Coordinator
            of {on ? `${side} clubs` : "the district"} is listed.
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
                const mark = marks[rowKey(c)];
                return (
                  <li
                    key={rowKey(c)}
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
                            value={notes[rowKey(c)] ?? ""}
                            onChange={(e) =>
                              setNotes({
                                ...notes,
                                [rowKey(c)]: e.target.value,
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
                                  [rowKey(c)]: ch.value,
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
              No Coordinators here yet.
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
