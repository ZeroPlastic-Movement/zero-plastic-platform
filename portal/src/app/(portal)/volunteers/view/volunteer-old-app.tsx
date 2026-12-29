"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { FormError } from "@/components/form-error";
import {
  CorrectMarksDialog,
  OldEntries,
  OldRecordDialog,
  OldRecordSearch,
  OldRecordText,
  fmt,
} from "@/components/old-app";
import { ReasonDialog } from "@/components/reason-dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDate } from "@/components/volunteer-badges";
import { api, errorMessage } from "@/lib/api";
import type { OldAppEntry, VolunteerOldApp } from "@/lib/types";

// Volunteer profile, "Old app history": projects, dates and marks from the previous app, and
// for Coordinators and above the way to find and link a record when it wasn't found by itself.
export function VolunteerOldAppTab({
  userId,
  name,
  onChange,
}: {
  userId: string;
  name: string;
  /** Points changed: the rest of the profile reloads. */
  onChange: () => void;
}) {
  const [data, setData] = useState<VolunteerOldApp | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [viewing, setViewing] = useState<number | null>(null);
  const [unlinking, setUnlinking] = useState<number | null>(null);
  const [correcting, setCorrecting] = useState<OldAppEntry | null>(null);
  const [refusing, setRefusing] = useState(false);
  const [searching, setSearching] = useState(false);
  const url = `/portal/volunteers/${userId}/old-app`;

  const load = useCallback(() => {
    api<VolunteerOldApp>(url)
      .then((r) => {
        setData(r);
        setError(null);
      })
      .catch((err) => setError(errorMessage(err)));
  }, [url]);
  useEffect(load, [load]);

  function changed() {
    load();
    onChange();
  }

  async function run(work: () => Promise<unknown>, message: string) {
    try {
      await work();
      toast.success(message);
      changed();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  if (error) return <FormError message={error} />;
  if (!data) return <Skeleton className="h-48 w-full" />;

  const request = data.request;
  return (
    <div className="space-y-6">
      {request ? (
        <div className="space-y-3 rounded-md bg-info-light p-4 text-info">
          <p className="text-body-md">
            {name} asked for their old history on{" "}
            {formatDate(request.createdAt)}. In the old app they used{" "}
            {[request.email, request.mobile].filter(Boolean).join(" and ")}.
            {request.note ? ` Note: ${request.note}` : ""}
          </p>
          {data.canLink ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setRefusing(true)}
            >
              Can&apos;t find it
            </Button>
          ) : null}
        </div>
      ) : null}

      {data.records.map((r) => (
        <section key={r.id} className="space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3 rounded-md bg-muted p-4">
            <div className="min-w-0 space-y-1">
              <OldRecordText r={{ ...r, linked: false }} />
              <p className="text-body-sm text-muted-foreground">
                Old app total: {fmt(r.oldAppTotal)}.{" "}
                {r.linkMethod === "AUTO"
                  ? "Linked by the system"
                  : `Linked by ${r.linkedBy ?? "a leader"}`}
                {r.linkedAt ? `, ${formatDate(r.linkedAt)}` : ""}.
                {r.linkNote ? ` Checked: ${r.linkNote}` : ""}
              </p>
            </div>
            {data.canUnlink ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setUnlinking(r.id)}
              >
                Unlink
              </Button>
            ) : null}
          </div>
          <OldEntries
            entries={r.entries}
            onCorrect={data.canCorrect ? setCorrecting : undefined}
          />
        </section>
      ))}

      {!data.records.length ? (
        <div className="py-4 text-center">
          <p className="text-heading-sm text-contrast">
            No old app history linked
          </p>
          <p className="mt-1 text-body-md text-muted-foreground">
            {data.canLink
              ? "If they used the old app, find their record below."
              : "If they used the old app, their Coordinator can find and link their record."}
          </p>
        </div>
      ) : null}

      {data.candidates.length ? (
        <section className="space-y-3">
          <h2 className="text-heading-sm text-contrast">Possible matches</h2>
          <ul className="divide-y rounded-md border">
            {data.candidates.map((c) => (
              <li
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              >
                <OldRecordText r={c} why={c.why} />
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      void run(
                        () =>
                          api(`${url}/not-same`, {
                            method: "POST",
                            body: { oldId: c.id },
                          }),
                        "It won't be suggested again",
                      )
                    }
                  >
                    Not this person
                  </Button>
                  <Button size="sm" onClick={() => setViewing(c.id)}>
                    See and link
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {data.canLink ? (
        searching || (!data.records.length && !data.candidates.length) ? (
          <section className="space-y-3">
            <h2 className="text-heading-sm text-contrast">
              Search the old records
            </h2>
            <OldRecordSearch onOpen={(r) => setViewing(r.id)} />
          </section>
        ) : (
          <Button variant="outline" onClick={() => setSearching(true)}>
            Search for another old record
          </Button>
        )
      ) : null}

      <OldRecordDialog
        oldId={viewing}
        linkTo={{ userId, name }}
        onOpenChange={(o) => !o && setViewing(null)}
        onLinked={changed}
      />
      <CorrectMarksDialog
        entry={correcting}
        onOpenChange={(o) => !o && setCorrecting(null)}
        onDone={() => {
          setCorrecting(null);
          changed();
        }}
      />
      <ReasonDialog
        open={unlinking !== null}
        title="Unlink this old record?"
        text={`Its points and projects leave ${name}'s profile, and they see your reason. The record can then be linked to the right person.`}
        button="Unlink"
        onOpenChange={(o) => !o && setUnlinking(null)}
        onConfirm={async (reason) => {
          await run(
            () =>
              api(`${url}/unlink`, {
                method: "POST",
                body: { oldId: unlinking, reason },
              }),
            "Old record unlinked",
          );
          setUnlinking(null);
        }}
      />
      <ReasonDialog
        open={refusing}
        title="Answer this request?"
        text={`${name} sees your answer in the app and can ask again with other details.`}
        button="Send answer"
        destructive={false}
        onOpenChange={setRefusing}
        onConfirm={async (reason) => {
          await run(
            () =>
              api(`/portal/old-app/requests/${request?.id}/reject`, {
                method: "POST",
                body: { reason },
              }),
            "Answer sent",
          );
          setRefusing(false);
        }}
      />
    </div>
  );
}
