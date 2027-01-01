"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { FormError } from "@/components/form-error";
import { count, fmt } from "@/components/old-app";
import { ReasonDialog } from "@/components/reason-dialog";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/components/volunteer-badges";
import { ApiError, api, errorMessage } from "@/lib/api";
import { readOldAppFile, type OldAppFile } from "@/lib/old-app-file";
import type { OldAppDeleted } from "@/lib/types";

const PAGE = 10;

/** Super admin: old records of people who deleted their account, to give one back when its owner asks. */
export function DeletedCard({ onChange }: { onChange: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<OldAppDeleted[] | null>(null);
  const [people, setPeople] = useState<Map<number, OldAppFile["users"][number]> | null>(null);
  const [restoring, setRestoring] = useState<OldAppDeleted | null>(null);
  const [shown, setShown] = useState(PAGE);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api<{ items: OldAppDeleted[] }>("/portal/admin/old-app/deleted")
      .then((r) => setItems(r.items))
      .catch((err) => {
        // The portal can be newer than the server for a few minutes.
        if (!(err instanceof ApiError && err.status === 404)) setError(errorMessage(err));
      });
  }, []);
  useEffect(load, [load]);

  async function read(file: File) {
    setReading(true);
    setError(null);
    try {
      const text = await file.text();
      setPeople(new Map(readOldAppFile(text).users.map((u) => [u.id, u])));
    } catch (err) {
      setError(err instanceof Error ? err.message : "This file can't be read.");
    } finally {
      setReading(false);
    }
  }

  async function restore(reason: string) {
    const person = restoring && people?.get(restoring.id);
    if (!person) return;
    try {
      await api(`/portal/admin/old-app/deleted/${person.id}/restore`, {
        method: "POST",
        body: { person, reason },
      });
      toast.success("Restored. You can now link it to their account.");
      setRestoring(null);
      load();
      onChange();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  const nameOf = (id: number) => {
    const p = people?.get(id);
    return p ? `${p.firstName} ${p.lastName}`.trim() || "No name" : null;
  };

  if (!items && !error) return null;
  return (
    <section className="space-y-4 rounded-md border bg-card p-5">
      <div>
        <h2 className="text-heading-sm text-contrast">
          Deleted accounts ({fmt(items?.length ?? 0)})
        </h2>
        <p className="mt-1 text-body-md text-muted-foreground">
          These people deleted their account, so their names are hidden. Their
          old marks are kept. If someone asks for their old history back, choose
          the old app&apos;s database file (.sql) to see the names, then restore
          their record. The file is read on this computer, and only the person
          you restore is sent.
        </p>
      </div>
      <FormError message={error} />
      {items?.length ? (
        <>
          <input
            ref={input}
            type="file"
            accept=".sql"
            className="hidden"
            aria-label="Old app database file for deleted accounts"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void read(f);
            }}
          />
          {people ? null : (
            <Button
              variant="outline"
              disabled={reading}
              onClick={() => input.current?.click()}
            >
              {reading ? "Reading the file…" : "Choose the old file"}
            </Button>
          )}
          <ul className="divide-y rounded-md border">
            {items.slice(0, shown).map((r) => (
              <li
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"
              >
                <div className="min-w-0 space-y-1">
                  <p className="break-words text-body-md-strong text-contrast">
                    {nameOf(r.id) ?? "Name hidden"}
                  </p>
                  {people?.get(r.id)?.email ? (
                    <p className="break-words text-body-sm text-muted-foreground">
                      {people.get(r.id)?.email}
                    </p>
                  ) : null}
                  <p className="break-words text-body-sm text-contrast">
                    {fmt(r.points)} points · {count(r.projects, "project")}
                    {r.since ? ` · since ${formatDate(r.since)}` : ""} · deleted{" "}
                    {formatDate(r.deletedAt)} · old account {r.id}
                  </p>
                </div>
                {people ? (
                  people.has(r.id) ? (
                    <Button size="sm" onClick={() => setRestoring(r)}>
                      Restore
                    </Button>
                  ) : (
                    <span className="text-body-sm text-muted-foreground">
                      Not in this file
                    </span>
                  )
                ) : null}
              </li>
            ))}
          </ul>
          {items.length > shown ? (
            <Button variant="outline" onClick={() => setShown((n) => n + PAGE)}>
              Show more
            </Button>
          ) : null}
        </>
      ) : items ? (
        <p className="text-body-md text-muted-foreground">
          No deleted accounts with an old record.
        </p>
      ) : null}
      <ReasonDialog
        open={!!restoring}
        title={`Restore ${(restoring && nameOf(restoring.id)) ?? "this record"}?`}
        text="Do this only when the person asks for it. Their old name, email and number show in the portal again, and the record can be linked to their account."
        button="Restore"
        label="Who asked, and how you checked it is them"
        destructive={false}
        onOpenChange={(o) => !o && setRestoring(null)}
        onConfirm={restore}
      />
    </section>
  );
}
