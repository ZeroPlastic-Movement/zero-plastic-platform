"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { HistoryIcon } from "lucide-react";
import { toast } from "sonner";
import { FormError } from "@/components/form-error";
import {
  CorrectMarksDialog,
  OldRecordDialog,
  OldRecordSearch,
  OldRecordText,
  fmt,
} from "@/components/old-app";
import { PageHeader } from "@/components/page-header";
import { ReasonDialog } from "@/components/reason-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  VolunteerAvatar,
  formatDate,
  volunteerName,
} from "@/components/volunteer-badges";
import { canSeeOldApp, isNational } from "@/lib/access";
import { ApiError, api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type {
  OldAppEntry,
  OldAppMatch,
  OldAppMatches,
  OldAppOverview,
} from "@/lib/types";
import { DeletedCard } from "./deleted-card";
import { ImportCard } from "./import-card";
import { ProjectsCard } from "./projects-card";

const PAGE = 20;

export default function OldAppPage() {
  const { user } = useAuth();
  const router = useRouter();
  const [data, setData] = useState<OldAppOverview | null>(null);
  const [matches, setMatches] = useState<OldAppMatches | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [closed, setClosed] = useState(false);
  const [shown, setShown] = useState(PAGE);
  const [viewing, setViewing] = useState<{
    oldId: number;
    linkTo?: { userId: string; name: string };
  } | null>(null);
  const [refusing, setRefusing] = useState<OldAppMatch | null>(null);
  const [correcting, setCorrecting] = useState<OldAppEntry | null>(null);
  const allowed = user ? canSeeOldApp(user) : false;

  useEffect(() => {
    if (user && !allowed) router.replace("/dashboard/");
  }, [user, allowed, router]);

  const load = useCallback(() => {
    if (!allowed) return;
    Promise.all([
      api<OldAppOverview>("/portal/old-app"),
      api<OldAppMatches>("/portal/old-app/matches"),
    ])
      .then(([o, m]) => {
        setData(o);
        setMatches(m);
        setError(null);
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 403) setClosed(true);
        else setError(errorMessage(err));
      });
  }, [allowed]);
  useEffect(load, [load]);

  async function run(work: () => Promise<unknown>, message: string) {
    try {
      await work();
      toast.success(message);
      load();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  if (!allowed || !user) return null;
  const national = isNational(user);

  return (
    <div className="mx-auto max-w-[1000px] space-y-6">
      <PageHeader
        title="Old app records"
        description="Projects and marks from the previous app. Volunteers with the same email, and the same mobile number or name, get their history by themselves. People who changed their email or number, or signed in with Apple, are suggested here by name."
      />
      <FormError message={error} />
      {closed ? (
        <Box title="Not open yet">
          Old app records open here once the national team has added them.
        </Box>
      ) : !data || !matches ? (
        error ? null : (
          <Skeleton className="h-48 w-full" />
        )
      ) : (
        <>
          {national ? (
            <Status data={data} matches={matches} />
          ) : null}
          {user.isSuperAdmin ? (
            <ImportCard data={data} matches={matches} onChange={load} />
          ) : null}
          {user.isSuperAdmin && data.volunteers ? (
            <DeletedCard onChange={load} />
          ) : null}

          {data.volunteers ? (
            <section className="space-y-3">
              <h2 className="text-heading-sm text-contrast">
                Search the old records
              </h2>
              <OldRecordSearch onOpen={(r) => setViewing({ oldId: r.id })} />
              <p className="text-body-sm text-muted-foreground">
                To link a record, open the Volunteer&apos;s profile and use the
                Old app history tab.
              </p>
            </section>
          ) : null}

          {data.volunteers ? (
            <section className="space-y-3">
              <h2 className="text-heading-sm text-contrast">
                Requests and possible matches ({fmt(matches.total)})
              </h2>
              {matches.items.length ? (
                <ul className="space-y-3">
                  {matches.items.slice(0, shown).map((m) => (
                    <MatchCard
                      key={m.userId}
                      m={m}
                      onSee={(oldId) =>
                        setViewing({
                          oldId,
                          linkTo: { userId: m.userId, name: volunteerName(m) },
                        })
                      }
                      onNot={(oldId) =>
                        void run(
                          () =>
                            api(
                              `/portal/volunteers/${m.userId}/old-app/not-same`,
                              { method: "POST", body: { oldId } },
                            ),
                          "It won't be suggested again",
                        )
                      }
                      onRefuse={() => setRefusing(m)}
                    />
                  ))}
                </ul>
              ) : (
                <Box title="Nothing to check">
                  Requests from the app and possible matches show here.
                </Box>
              )}
              {matches.items.length > shown ? (
                <Button
                  variant="outline"
                  onClick={() => setShown((n) => n + PAGE)}
                >
                  Show more
                </Button>
              ) : null}
            </section>
          ) : null}

          {national && data.volunteers ? <ProjectsCard onChange={load} /> : null}

          {data.check.length ? (
            <section className="space-y-3">
              <h2 className="text-heading-sm text-contrast">
                Marks to check ({fmt(data.check.length)})
              </h2>
              <p className="text-body-md text-muted-foreground">
                More than 300 marks were added by hand for one project in the
                old app. Some are totals of many projects. They count as they
                are until someone changes them.
              </p>
              <ul className="divide-y rounded-md border bg-card">
                {data.check.map((e) => (
                  <li
                    key={e.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
                  >
                    <div className="min-w-0">
                      <button
                        type="button"
                        className="text-left text-body-md-strong text-contrast hover:underline"
                        onClick={() => setViewing({ oldId: e.volunteer.id })}
                      >
                        {e.volunteer.name || "No name"}
                      </button>
                      <p className="break-words text-body-sm text-muted-foreground">
                        {e.project ?? "Old app project"}
                        {e.date ? ` · ${formatDate(e.date)}` : ""}
                        {e.note ? ` · ${e.note}` : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-body-md-strong text-contrast">
                        {fmt(e.points)}
                      </span>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setCorrecting(e)}
                      >
                        Check
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}

      <OldRecordDialog
        oldId={viewing?.oldId ?? null}
        linkTo={viewing?.linkTo}
        onOpenChange={(o) => !o && setViewing(null)}
        onLinked={load}
      />
      <CorrectMarksDialog
        entry={correcting}
        onOpenChange={(o) => !o && setCorrecting(null)}
        onDone={() => {
          setCorrecting(null);
          load();
        }}
      />
      <ReasonDialog
        open={!!refusing}
        title="Answer this request?"
        text="The Volunteer sees your answer in the app and can ask again with other details."
        button="Send answer"
        destructive={false}
        onOpenChange={(o) => !o && setRefusing(null)}
        onConfirm={async (reason) => {
          await run(
            () =>
              api(`/portal/old-app/requests/${refusing?.request?.id}/reject`, {
                method: "POST",
                body: { reason },
              }),
            "Answer sent",
          );
          setRefusing(null);
        }}
      />
    </div>
  );
}

function Box({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-md border bg-card px-6 py-12 text-center">
      <HistoryIcon className="mx-auto mb-3 size-8 text-icon-subtle" />
      <p className="text-heading-sm text-contrast">{title}</p>
      <p className="mt-1 text-body-md text-muted-foreground">{children}</p>
    </div>
  );
}

function Status({
  data,
  matches,
}: {
  data: OldAppOverview;
  matches: OldAppMatches;
}) {
  const stats = [
    { label: "Old records", value: data.volunteers },
    { label: "Linked to an account", value: data.linked },
    { label: "To check by hand", value: matches.total },
  ];
  return (
    <div className="grid gap-3 sm:grid-cols-4">
      <div className="rounded-md border bg-card p-4">
        <Badge data-tone={data.live ? "brand" : "muted"}>
          {data.live ? "On" : "Off"}
        </Badge>
        <p className="mt-2 text-body-sm">
          {data.live
            ? "Volunteers see their old history"
            : "Volunteers don't see anything yet"}
        </p>
      </div>
      {stats.map((s) => (
        <div key={s.label} className="rounded-md border bg-card p-4">
          <p className="text-number-md text-contrast">{fmt(s.value)}</p>
          <p className="mt-1 text-body-sm">{s.label}</p>
        </div>
      ))}
    </div>
  );
}

function MatchCard({
  m,
  onSee,
  onNot,
  onRefuse,
}: {
  m: OldAppMatch;
  onSee: (oldId: number) => void;
  onNot: (oldId: number) => void;
  onRefuse: () => void;
}) {
  return (
    <li className="rounded-md border bg-card">
      <div className="flex items-start gap-4 p-5">
        <VolunteerAvatar name={m.name} photoUrl={m.photoUrl} verified={m.verified} size={40} />
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-body-md-strong text-contrast">
            {volunteerName(m)}
          </p>
          <p className="break-words text-body-sm text-muted-foreground">
            {[m.email, m.phone, m.club ?? "No club yet"]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {m.request ? (
            <p className="break-words text-body-sm text-contrast">
              Asked on {formatDate(m.request.createdAt)}. In the old app they
              used{" "}
              {[m.request.email, m.request.mobile].filter(Boolean).join(" and ")}
              .{m.request.note ? ` Note: ${m.request.note}` : ""}
            </p>
          ) : null}
        </div>
        {m.request ? (
          <div className="flex flex-col items-end gap-2">
            <Badge data-tone="amber">Asked</Badge>
            <Button size="sm" variant="outline" onClick={onRefuse}>
              Can&apos;t find it
            </Button>
          </div>
        ) : null}
      </div>
      {m.candidates.length ? (
        <ul className="divide-y border-t">
          {m.candidates.map((c) => (
            <li
              key={c.id}
              className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"
            >
              <OldRecordText r={c} why={c.why} />
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => onNot(c.id)}>
                  Not this person
                </Button>
                <Button size="sm" onClick={() => onSee(c.id)}>
                  See and link
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="border-t px-5 py-3 text-body-sm text-muted-foreground">
          No old record looks like this Volunteer. Search above, then link it
          from their profile.
        </p>
      )}
    </li>
  );
}
