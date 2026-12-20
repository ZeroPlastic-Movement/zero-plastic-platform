"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeftIcon } from "lucide-react";
import { FormError } from "@/components/form-error";
import { Skeleton } from "@/components/ui/skeleton";
import { canSeeVolunteers } from "@/lib/access";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import {
  type ClubMeetingRecord,
  StatusPill,
  meetingDate,
  rateText,
} from "@/lib/meetings";

const th =
  "border-b px-5 py-2.5 text-left text-label-card text-muted-foreground";
const td = "border-b px-5 py-3 text-body-md align-top";

export function ClubRecord() {
  const { user } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const clubId = params.get("id");
  const [data, setData] = useState<ClubMeetingRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const allowed = user ? canSeeVolunteers(user) : false;

  useEffect(() => {
    if (user && !allowed) router.replace("/dashboard/");
  }, [user, allowed, router]);

  useEffect(() => {
    if (!allowed || !clubId) return;
    api<ClubMeetingRecord>(`/portal/clubs/${clubId}/meetings`)
      .then(setData)
      .catch((err) => setError(errorMessage(err)));
  }, [allowed, clubId]);

  if (!allowed) return null;

  return (
    <div className="mx-auto max-w-[1100px] space-y-6">
      <div>
        <Link
          href="/meetings/?type=EXCO"
          className="inline-flex items-center gap-1 text-body-sm text-subtle"
        >
          <ArrowLeftIcon className="size-3.5" /> Meetings
        </Link>
        <h1 className="mt-1 text-heading-lg text-contrast">
          {data ? `${data.club.name} · meeting record` : "Meeting record"}
        </h1>
        <p className="mt-1 text-body-md text-muted-foreground">
          Saturday Exco meetings{data ? `, ${data.term}` : ""}. Who attended,
          and who replaced the President.
        </p>
      </div>

      <FormError message={clubId ? error : "No chapter picked"} />

      {!data ? (
        error || !clubId ? null : (
          <Skeleton className="h-96 w-full" />
        )
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
            <Stat
              label="Meetings held"
              value={
                <>
                  {data.held}
                  {data.notRecorded ? (
                    <span className="text-body-sm text-muted-foreground">
                      {" "}
                      ({data.notRecorded} not recorded)
                    </span>
                  ) : null}
                </>
              }
            />
            <Stat label="Present" value={data.present} tone="text-success" />
            <Stat
              label="Represented"
              value={data.represented}
              tone="text-info"
            />
            <Stat
              label="Absent"
              value={
                <>
                  {data.absent + data.excused}
                  {data.excused ? (
                    <span className="text-body-sm text-warning">
                      {" "}
                      ({data.excused} excused)
                    </span>
                  ) : null}
                </>
              }
              tone="text-error"
            />
            <Stat label="Attendance" value={rateText(data.rate)} />
          </div>

          <section className="overflow-hidden rounded-md border bg-card">
            <h2 className="px-5 py-4 text-heading-sm text-contrast">
              Each meeting
            </h2>
            <div className="overflow-x-auto">
              {data.history.length ? (
                <table className="w-full">
                  <thead>
                    <tr>
                      <th className={th}>Date</th>
                      <th className={th}>Result</th>
                      <th className={th}>Who attended</th>
                      <th className={th}>Replaced the President</th>
                      <th className={th}>Recorded by</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.history.map((h) => (
                      <tr key={h.date}>
                        <td
                          className={`${td} whitespace-nowrap font-semibold text-contrast`}
                        >
                          {meetingDate(h.date)}
                        </td>
                        <td className={td}>
                          <StatusPill status={h.status} />
                        </td>
                        <td className={td}>
                          {h.attended.length
                            ? h.attended.map((a) => a.name).join(", ")
                            : "Nobody"}
                          {h.note ? (
                            <p className="text-body-sm text-muted-foreground">
                              “{h.note}”
                            </p>
                          ) : null}
                        </td>
                        <td className={td}>
                          {h.representative
                            ? `${h.representative.name} (${h.representative.title})`
                            : "–"}
                        </td>
                        <td className={`${td} whitespace-nowrap`}>
                          {h.recordedBy?.name
                            ? `${h.recordedBy.name}${h.recordedBy.role ? ` (${h.recordedBy.role})` : ""}`
                            : "–"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="px-5 pb-6 text-body-md text-muted-foreground">
                  No Exco meeting recorded for this year yet.
                </p>
              )}
            </div>
          </section>

          <section className="overflow-hidden rounded-md border bg-card">
            <h2 className="px-5 py-4 text-heading-sm text-contrast">
              By person
            </h2>
            <div className="overflow-x-auto">
              {data.byPerson.length ? (
                <table className="w-full">
                  <thead>
                    <tr>
                      <th className={th}>Volunteer</th>
                      <th className={th}>Position</th>
                      <th className={th}>Attended</th>
                      <th className={th}>Missed</th>
                      <th className={th}>Stood in for the President</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.byPerson.map((p) => (
                      <tr key={p.userId}>
                        <td className={`${td} font-semibold text-contrast`}>
                          {p.name}
                        </td>
                        <td className={td}>{p.title}</td>
                        <td className={td}>
                          {p.attended} of {p.attended + p.missed}
                        </td>
                        <td className={td}>{p.missed}</td>
                        <td className={td}>
                          {p.stoodIn
                            ? `${p.stoodIn} time${p.stoodIn > 1 ? "s" : ""}`
                            : "–"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="px-5 pb-6 text-body-md text-muted-foreground">
                  Nobody recorded yet.
                </p>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: React.ReactNode;
  tone?: string;
}) {
  return (
    <div className="rounded-md border bg-card px-5 py-4">
      <p className="text-body-sm text-muted-foreground">{label}</p>
      <p className={`mt-1 text-heading-lg ${tone ?? "text-contrast"}`}>
        {value}
      </p>
    </div>
  );
}
