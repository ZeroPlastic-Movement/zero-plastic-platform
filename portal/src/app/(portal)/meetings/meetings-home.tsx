"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { CalendarCheckIcon } from "lucide-react";
import { FormError } from "@/components/form-error";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { canSeeVolunteers, districtIds, isNational } from "@/lib/access";
import { api, errorMessage } from "@/lib/api";
import { useClubSide } from "@/lib/club-side";
import { useAuth } from "@/lib/auth";
import {
  ALL_DISTRICTS,
  type MeetingType,
  type MeetingsOverview,
  StatusDots,
  StatusLegend,
  meetingDate,
  rateText,
} from "@/lib/meetings";

export function MeetingsHome() {
  const { user } = useAuth();
  const { on, addTo } = useClubSide();
  const router = useRouter();
  const params = useSearchParams();
  const type: MeetingType =
    params.get("type") === "COORDINATORS" ? "COORDINATORS" : "EXCO";
  // Whoever looks after several districts starts with all of them in one list.
  const several = user
    ? on && (isNational(user) || districtIds(user).length > 1)
    : false;
  const districtId =
    params.get("districtId") ?? (several ? ALL_DISTRICTS : null);
  const [data, setData] = useState<MeetingsOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const allowed = user ? canSeeVolunteers(user) : false;

  useEffect(() => {
    if (user && !allowed) router.replace("/dashboard/");
  }, [user, allowed, router]);

  useEffect(() => {
    if (!allowed) return;
    const qs = addTo(new URLSearchParams({ type }));
    if (districtId) qs.set("districtId", districtId);
    api<MeetingsOverview>(`/portal/meetings?${qs}`)
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((err) => setError(errorMessage(err)));
  }, [allowed, type, districtId, addTo]);

  function setParam(key: string, value: string) {
    const qs = new URLSearchParams(params.toString());
    qs.set(key, value);
    router.replace(`/meetings/?${qs}`);
  }

  if (!allowed) return null;
  const shownDistrict = data?.district?.id ?? ALL_DISTRICTS;
  const recordHref = data
    ? type === "EXCO"
      ? `/meetings/exco/?date=${data.latestDate}&districtId=${shownDistrict}`
      : `/meetings/coordinators/?date=${data.latestDate}&districtId=${shownDistrict}`
    : "#";

  return (
    <div className="mx-auto max-w-[1100px] space-y-6">
      <PageHeader
        title="Meetings"
        description={
          <>
            Compulsory meetings
            {data ? (
              <>
                {" "}
                in{" "}
                <strong className="text-contrast">
                  {data.district?.name ?? "all districts"}
                </strong>
              </>
            ) : null}
            : the Exco meeting on Saturdays (every chapter&apos;s President, or
            someone in their place) and the Coordinators meeting on Sundays.
          </>
        }
        actions={
          <>
            {data && data.districts.length > 1 ? (
              <div className="w-[220px]">
                <Select
                  value={shownDistrict}
                  onValueChange={(v) => setParam("districtId", v)}
                >
                  <SelectTrigger aria-label="District">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {several ? (
                      <SelectItem value={ALL_DISTRICTS}>
                        All districts
                      </SelectItem>
                    ) : null}
                    {data.districts.map((d) => (
                      <SelectItem key={d.id} value={d.id}>
                        {d.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
            {data?.canRecord ? (
              <Button asChild>
                <Link href={recordHref}>
                  <CalendarCheckIcon />
                  {type === "EXCO"
                    ? "Record Saturday attendance"
                    : "Record Sunday attendance"}
                </Link>
              </Button>
            ) : null}
          </>
        }
      />

      <Tabs value={type} onValueChange={(v) => setParam("type", v)}>
        <TabsList>
          <TabsTrigger value="EXCO">Exco meetings · Saturday</TabsTrigger>
          <TabsTrigger value="COORDINATORS">
            Coordinators meetings · Sunday
          </TabsTrigger>
        </TabsList>
      </Tabs>

      <FormError message={error} />

      {!data ? (
        error ? null : (
          <Skeleton className="h-72 w-full" />
        )
      ) : data.type === "EXCO" ? (
        <ExcoOverview data={data} />
      ) : (
        <CoordinatorsOverview data={data} />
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

function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-md border bg-card">
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 py-4">
        <h2 className="text-heading-sm text-contrast">{title}</h2>
        {hint ? (
          <p className="text-body-sm text-muted-foreground">{hint}</p>
        ) : null}
      </div>
      <div className="overflow-x-auto">{children}</div>
    </section>
  );
}

const th =
  "border-b px-5 py-2.5 text-left text-label-card text-muted-foreground";
const td = "border-b px-5 py-3 text-body-md";

function Empty({ text }: { text: string }) {
  return <p className="px-5 pb-6 text-body-md text-muted-foreground">{text}</p>;
}

function ExcoOverview({ data }: { data: MeetingsOverview }) {
  const latest = data.meetings[0];
  const chapters = data.chapters ?? [];
  return (
    <>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Stat
          label="Last meeting"
          value={latest ? meetingDate(latest.date) : "None yet"}
        />
        <Stat
          label="Present (President came)"
          value={latest?.present ?? 0}
          tone="text-success"
        />
        <Stat
          label="Represented (someone replaced)"
          value={latest?.represented ?? 0}
          tone="text-info"
        />
        <Stat
          label="Absent or excused / not recorded"
          value={
            <>
              {(latest?.absent ?? 0) + (latest?.excused ?? 0)}
              <span className="text-heading-sm text-muted-foreground">
                {" "}
                / {latest?.notRecorded ?? chapters.length}
              </span>
            </>
          }
          tone="text-error"
        />
      </div>

      <Section
        title="Chapters at a glance"
        hint="Last 8 Saturdays. Open a chapter for its full record."
      >
        {chapters.length ? (
          <table className="w-full">
            <thead>
              <tr>
                <th className={th}>Chapter</th>
                <th className={th}>Coordinator</th>
                <th className={th}>Present</th>
                <th className={th}>Represented</th>
                <th className={th}>Absent</th>
                <th className={th}>Attendance</th>
                <th className={th}>Latest 4</th>
              </tr>
            </thead>
            <tbody>
              {chapters.map((c) => (
                <tr key={c.clubId} className="hover:bg-muted">
                  <td className={td}>
                    <Link
                      href={`/meetings/club/?id=${c.clubId}`}
                      className="text-body-md-strong text-link underline underline-offset-2"
                    >
                      {c.name}
                    </Link>
                    {c.missedTwoInRow ? (
                      <span className="ml-2 rounded-full bg-error-light px-2 py-0.5 text-body-xs font-semibold text-error">
                        Missed 2 in a row
                      </span>
                    ) : null}
                    {data.district ? null : (
                      <span className="block text-body-sm text-muted-foreground">
                        {c.district}
                      </span>
                    )}
                  </td>
                  <td className={td}>{c.coordinators.join(", ") || "–"}</td>
                  <td className={td}>{c.present}</td>
                  <td className={td}>{c.represented}</td>
                  <td
                    className={`${td} ${c.absent + c.excused >= 2 ? "font-semibold text-error" : ""}`}
                  >
                    {c.absent + c.excused}
                    {c.excused ? (
                      <span className="text-body-sm text-warning">
                        {" "}
                        ({c.excused} excused)
                      </span>
                    ) : null}
                  </td>
                  <td className={`${td} font-semibold text-contrast`}>
                    {rateText(c.rate)}
                  </td>
                  <td className={td}>
                    <StatusDots last={c.last} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Empty text="No chapters to show." />
        )}
        <div className="px-5 py-3">
          <StatusLegend />
        </div>
      </Section>

      <Section title="Past Exco meetings">
        {data.meetings.length ? (
          <table className="w-full">
            <thead>
              <tr>
                <th className={th}>Date</th>
                <th className={th}>Present</th>
                <th className={th}>Represented</th>
                <th className={th}>Absent</th>
                <th className={th}>Not recorded</th>
                <th className={th}>Recorded by</th>
                <th className={th} />
              </tr>
            </thead>
            <tbody>
              {data.meetings.map((m) => (
                <tr key={m.date} className="hover:bg-muted">
                  <td className={`${td} font-semibold text-contrast`}>
                    {meetingDate(m.date)}
                  </td>
                  <td className={td}>{m.present}</td>
                  <td className={td}>{m.represented}</td>
                  <td className={td}>{m.absent + m.excused}</td>
                  <td className={td}>{m.notRecorded}</td>
                  <td className={td}>{m.recordedBy.join(", ") || "–"}</td>
                  <td className={`${td} text-right`}>
                    <Button asChild variant="outline" size="sm">
                      <Link
                        href={`/meetings/exco/?date=${m.date}&districtId=${data.district?.id ?? ALL_DISTRICTS}`}
                      >
                        Open
                      </Link>
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Empty
            text={
              data.canRecord
                ? "No Exco meeting recorded yet. Use “Record Saturday attendance” after this Saturday’s meeting."
                : "No Exco meeting recorded yet."
            }
          />
        )}
      </Section>
    </>
  );
}

function CoordinatorsOverview({ data }: { data: MeetingsOverview }) {
  const coords = data.coordinators ?? [];
  return (
    <>
      {!data.canRecord ? (
        <div
          data-slot="alert"
          data-tone="info"
          className="rounded-md px-4 py-3 text-body-md"
        >
          A District Director records the Coordinators meeting. You can see your
          own attendance here.
        </div>
      ) : null}
      <Section title="Coordinators" hint="Last 8 Sundays.">
        {coords.length ? (
          <table className="w-full">
            <thead>
              <tr>
                <th className={th}>Coordinator</th>
                <th className={th}>Chapters</th>
                <th className={th}>Attended</th>
                <th className={th}>Missed</th>
                <th className={th}>Attendance</th>
                <th className={th}>Latest 4</th>
              </tr>
            </thead>
            <tbody>
              {coords.map((c) => (
                <tr
                  key={`${c.districtId}:${c.portalUserId}`}
                  className="hover:bg-muted"
                >
                  <td className={`${td} font-semibold text-contrast`}>
                    {c.name}
                    {c.missedTwoInRow ? (
                      <span className="ml-2 rounded-full bg-error-light px-2 py-0.5 text-body-xs font-semibold text-error">
                        Missed 2 in a row
                      </span>
                    ) : null}
                  </td>
                  <td className={td}>{c.chapters.join(", ")}</td>
                  <td className={td}>{c.present}</td>
                  <td
                    className={`${td} ${c.absent + c.excused >= 2 ? "font-semibold text-error" : ""}`}
                  >
                    {c.absent + c.excused}
                    {c.excused ? (
                      <span className="text-body-sm text-warning">
                        {" "}
                        ({c.excused} excused)
                      </span>
                    ) : null}
                  </td>
                  <td className={`${td} font-semibold text-contrast`}>
                    {rateText(c.rate)}
                  </td>
                  <td className={td}>
                    <StatusDots last={c.last} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Empty text="No Coordinators here yet. The super admin marks a portal account as Coordinator on Portal users." />
        )}
      </Section>

      <Section title="Past Coordinators meetings">
        {data.meetings.length ? (
          <table className="w-full">
            <thead>
              <tr>
                <th className={th}>Date</th>
                <th className={th}>Attended</th>
                <th className={th}>Excused</th>
                <th className={th}>Absent</th>
                <th className={th}>Recorded by</th>
                <th className={th} />
              </tr>
            </thead>
            <tbody>
              {data.meetings.map((m) => (
                <tr key={m.date} className="hover:bg-muted">
                  <td className={`${td} font-semibold text-contrast`}>
                    {meetingDate(m.date)}
                  </td>
                  <td className={td}>{m.present}</td>
                  <td className={td}>{m.excused}</td>
                  <td className={td}>{m.absent}</td>
                  <td className={td}>{m.recordedBy.join(", ") || "–"}</td>
                  <td className={`${td} text-right`}>
                    {data.canRecord ? (
                      <Button asChild variant="outline" size="sm">
                        <Link
                          href={`/meetings/coordinators/?date=${m.date}&districtId=${data.district?.id ?? ALL_DISTRICTS}`}
                        >
                          Open
                        </Link>
                      </Button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Empty text="No Coordinators meeting recorded yet." />
        )}
      </Section>
    </>
  );
}
