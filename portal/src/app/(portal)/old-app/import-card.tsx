"use client";

import { useRef, useState } from "react";
import { FileUpIcon } from "lucide-react";
import { toast } from "sonner";
import { FormError } from "@/components/form-error";
import { count, fmt } from "@/components/old-app";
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
import { formatDate } from "@/components/volunteer-badges";
import { api, errorMessage } from "@/lib/api";
import { readOldAppFile } from "@/lib/old-app-file";
import type { OldAppMatches, OldAppOverview, OldAppSummary } from "@/lib/types";

const TYPE = "application/vnd.zp-old-app";

/** Super admin: check the old app's file, save it, and switch the history on or off. */
export function ImportCard({
  data,
  matches,
  onChange,
}: {
  data: OldAppOverview;
  matches: OldAppMatches;
  onChange: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checked, setChecked] = useState<{
    body: Blob;
    summary: OldAppSummary;
  } | null>(null);
  const [asking, setAsking] = useState(false);

  const send = (body: Blob, save: boolean) =>
    api<{ summary: OldAppSummary }>(
      `/portal/admin/old-app/import?save=${save}`,
      { method: "POST", rawBody: body },
    );

  async function check(file: File) {
    setBusy("Reading the file…");
    setError(null);
    setChecked(null);
    try {
      const text = await file.text();
      let records;
      try {
        records = readOldAppFile(text);
      } catch (err) {
        setError(err instanceof Error ? err.message : "This file can't be read.");
        return;
      }
      const body = new Blob([JSON.stringify(records)], { type: TYPE });
      setChecked({ body, summary: (await send(body, false)).summary });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    if (!checked) return;
    setBusy("Saving… this can take a minute.");
    setError(null);
    try {
      await send(checked.body, true);
      setChecked(null);
      toast.success("Old app records saved");
      onChange();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function turn(live: boolean) {
    setAsking(false);
    setBusy(live ? "Linking Volunteers…" : "Turning off…");
    setError(null);
    try {
      const r = await api<{ linked: number }>("/portal/admin/old-app/live", {
        method: "PUT",
        body: { live },
      });
      toast.success(
        live
          ? `On. ${count(r.linked, "Volunteer")} got their old history.`
          : "Off. No new history is linked. What is already linked stays.",
      );
      onChange();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  const summary = checked?.summary ?? data.lastImport?.summary;
  return (
    <section className="space-y-4 rounded-md border bg-card p-5">
      <div>
        <h2 className="text-heading-sm text-contrast">
          Old app file (super admin)
        </h2>
        <p className="mt-1 text-body-md text-muted-foreground">
          Pick the old app&apos;s database file (.sql). It is read on this
          computer. Only names, contact details, projects and marks are sent,
          never passwords, and the file itself isn&apos;t kept. You see the
          totals before anything is saved.
        </p>
      </div>
      <FormError message={error} />
      {summary ? (
        <div className="rounded-md bg-muted p-4">
          <p className="text-body-md-strong text-contrast">
            {checked
              ? "Checked, not saved yet"
              : `Saved ${formatDate(data.lastImport?.at ?? null)}`}
          </p>
          <Totals s={summary} />
        </div>
      ) : null}
      {busy ? (
        <p className="text-body-md text-contrast" role="status">
          {busy}
        </p>
      ) : (
        <div className="flex flex-wrap gap-2">
          <input
            ref={input}
            type="file"
            accept=".sql"
            className="hidden"
            aria-label="Old app database file"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void check(f);
            }}
          />
          {checked ? (
            <Button onClick={() => void save()}>Save these records</Button>
          ) : null}
          <Button variant="outline" onClick={() => input.current?.click()}>
            <FileUpIcon />
            {data.volunteers ? "Check a newer file" : "Choose file"}
          </Button>
          {data.volunteers && !checked ? (
            data.live ? (
              <Button variant="outline" onClick={() => void turn(false)}>
                Turn off
              </Button>
            ) : (
              <Button onClick={() => setAsking(true)}>
                Turn on for Volunteers
              </Button>
            )
          ) : null}
        </div>
      )}
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Turn on old app history?</AlertDialogTitle>
            <AlertDialogDescription>
              {count(matches.automatic, "Volunteer")} in the new app will get
              their old points, projects and join date now, with an alert.
              Everyone who signs up later gets theirs the same way.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void turn(true)}>
              Turn on
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

function Totals({ s }: { s: OldAppSummary }) {
  const rows: [string, string][] = [
    ["Volunteers", `${fmt(s.volunteers)} (${fmt(s.withHistory)} with projects)`],
    ["Projects", fmt(s.projects)],
    ["Marks in the old app", fmt(s.oldAppMarks)],
    [
      "Added for missing check-outs",
      `${fmt(s.noCheckOut.marksAdded)} (${count(s.noCheckOut.entries, "check-in")}, ${count(s.noCheckOut.volunteers, "Volunteer")})`,
    ],
    ...(s.notCounted
      ? ([
          [
            "Left out (test projects)",
            `${fmt(s.notCounted.marks)} (${count(s.notCounted.projects, "project")}, ${count(s.notCounted.volunteers, "Volunteer")})`,
          ],
        ] as [string, string][])
      : []),
    ["Marks that will count", fmt(s.marks)],
    ["500 or more (certificate)", fmt(s.levels.certified)],
    ["1,000 or more", fmt(s.levels.hero)],
    ["2,000 or more", fmt(s.levels.superHero)],
    ["3,000 or more", fmt(s.levels.legendary)],
    ...(s.levels.titan === undefined ? [] : ([["5,000 or more", fmt(s.levels.titan)]] as [string, string][])),
    ...(s.levels.platinum === undefined ? [] : ([["7,000 or more", fmt(s.levels.platinum)]] as [string, string][])),
    ["Marks to check by a person", fmt(s.needsCheck)],
  ];
  return (
    <dl className="mt-3 grid gap-x-6 gap-y-2 text-body-md sm:grid-cols-[240px_1fr]">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted-foreground">{k}</dt>
          <dd className="text-contrast">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
