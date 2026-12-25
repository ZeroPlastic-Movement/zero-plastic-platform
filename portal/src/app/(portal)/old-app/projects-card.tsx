"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { FormError } from "@/components/form-error";
import { NOT_COUNTED, count, fmt } from "@/components/old-app";
import { ReasonDialog } from "@/components/reason-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatDate } from "@/components/volunteer-badges";
import { api, errorMessage } from "@/lib/api";
import type { OldAppProjectRow } from "@/lib/types";

const PAGE = 10;

/** National team: old projects that don't count, with a way to put one back or leave one out. */
export function ProjectsCard({ onChange }: { onChange: () => void }) {
  const [items, setItems] = useState<OldAppProjectRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<"out" | "in">("out");
  const [q, setQ] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [deciding, setDeciding] = useState<OldAppProjectRow | null>(null);

  const load = useCallback(() => {
    api<{ items: OldAppProjectRow[] }>("/portal/old-app/projects")
      .then((r) => {
        setItems(r.items);
        setError(null);
      })
      .catch((err) => setError(errorMessage(err)));
  }, []);
  useEffect(load, [load]);

  async function decide(reason: string) {
    if (!deciding) return;
    try {
      await api(`/portal/old-app/projects/${deciding.id}`, {
        method: "PUT",
        body: { counted: !deciding.counted, reason },
      });
      toast.success(deciding.counted ? "Left out" : "Counted again");
      setDeciding(null);
      load();
      onChange();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  const out = items?.filter((p) => !p.counted) ?? [];
  const inside = items?.filter((p) => p.counted) ?? [];
  const list = (view === "out" ? out : inside).filter((p) =>
    (p.name ?? "").toLowerCase().includes(q.trim().toLowerCase()),
  );

  return (
    <section className="space-y-3">
      <h2 className="text-heading-sm text-contrast">Old projects</h2>
      <p className="text-body-md text-muted-foreground">
        Test projects, and projects where fewer than 4 people took part,
        don&apos;t count. You can put one back if it was real, or leave out one
        that wasn&apos;t.
      </p>
      <FormError message={error} />
      {!items ? (
        error ? null : (
          <Skeleton className="h-32 w-full" />
        )
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <Tabs
              value={view}
              onValueChange={(v) => {
                setView(v as typeof view);
                setShown(PAGE);
              }}
            >
              <TabsList>
                <TabsTrigger value="out">
                  Not counted ({fmt(out.length)})
                </TabsTrigger>
                <TabsTrigger value="in">
                  Counted ({fmt(inside.length)})
                </TabsTrigger>
              </TabsList>
            </Tabs>
            <Input
              className="max-w-[320px]"
              aria-label="Search old projects"
              placeholder="Project name"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setShown(PAGE);
              }}
            />
          </div>
          {list.length ? (
            <ul className="divide-y rounded-md border bg-card">
              {list.slice(0, shown).map((p) => (
                <li
                  key={p.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="break-words text-body-md-strong text-contrast">
                        {p.name ?? "Name not kept"}
                      </span>
                      {p.decided ? (
                        <Badge data-tone="outlined">Decided by a person</Badge>
                      ) : p.leftOut === "TEST" ? (
                        <Badge data-tone="amber">Test</Badge>
                      ) : null}
                    </div>
                    <p className="text-body-sm text-muted-foreground">
                      {p.date ? `${formatDate(p.date)} · ` : ""}
                      {count(p.people, "person", "people")},{" "}
                      {fmt(p.bothPeople)} checked in and out · {fmt(p.marks)}{" "}
                      marks
                    </p>
                    {p.decided ? (
                      <p className="break-words text-body-sm text-contrast">
                        {formatDate(p.decided.at)}: {p.decided.reason}
                      </p>
                    ) : !p.counted && p.leftOut ? (
                      <p className="text-body-sm text-contrast">
                        Not counted: {NOT_COUNTED[p.leftOut]}
                      </p>
                    ) : null}
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setDeciding(p)}
                  >
                    {p.counted ? "Leave out" : "Count it"}
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-body-md text-muted-foreground">No projects.</p>
          )}
          {list.length > shown ? (
            <Button variant="outline" onClick={() => setShown((n) => n + PAGE)}>
              Show more
            </Button>
          ) : null}
        </>
      )}
      <ReasonDialog
        open={!!deciding}
        title={deciding?.counted ? "Leave out this project?" : "Count this project?"}
        text={
          deciding
            ? `${deciding.name ?? "This project"}: ${fmt(deciding.marks)} marks for ${count(deciding.people, "person", "people")}. ${deciding.counted ? "They leave" : "They are added to"} the Volunteers' totals at once.`
            : ""
        }
        button={deciding?.counted ? "Leave out" : "Count it"}
        destructive={!!deciding?.counted}
        onOpenChange={(o) => !o && setDeciding(null)}
        onConfirm={decide}
      />
    </section>
  );
}
