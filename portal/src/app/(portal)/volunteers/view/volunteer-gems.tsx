"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ImageIcon, PencilIcon } from "lucide-react";
import {
  ACTIVITY_LABELS,
  EditGemsDialog,
  GemCount,
  GemStatusBadge,
  formatDay,
} from "@/components/gem-badges";
import { FormError } from "@/components/form-error";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api, errorMessage } from "@/lib/api";
import type { VolunteerGems as VolunteerGemsData } from "@/lib/types";

// Volunteer profile, Gems tab (chapter leader journey 7, screens 5 and 10).

export function VolunteerGems({
  clubId,
  path,
}: {
  /** Null: a Volunteer without a club. */
  clubId: string | null;
  /** The Volunteer's address in the API. */
  path: string;
}) {
  const [data, setData] = useState<VolunteerGemsData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<
    VolunteerGemsData["claims"][number] | null
  >(null);

  const load = useCallback(() => {
    api<VolunteerGemsData>(
      `${path}/gems`,
    )
      .then((res) => {
        setData(res);
        setError(null);
      })
      .catch((err) => setError(errorMessage(err)));
  }, [path]);

  useEffect(load, [load]);

  if (error) return <FormError message={error} />;
  if (!data) return <Skeleton className="h-48 w-full" />;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-3">
        <Stat label="Gems" value={String(data.totalGems)} />
        <Stat label="Claims waiting" value={String(data.waiting)} />
        <Stat label="Activity" value={ACTIVITY_LABELS[data.activity]} />
      </div>
      {data.awards && !data.awards.eligible ? (
        <p className="text-body-sm text-muted-foreground">
          Not yet eligible for awards. Still to do:{" "}
          {data.awards.missing.map((m) => m.name).join(", ")}.
        </p>
      ) : null}
      {data.claims.length === 0 ? (
        <div className="py-10 text-center">
          <p className="text-heading-sm text-contrast">No gem claims yet</p>
          <p className="mt-1 text-body-md text-muted-foreground">
            Claims for acts of kindness that this Volunteer sends from the app
            show here.
          </p>
        </div>
      ) : (
        <ul className="divide-y rounded-md border">
          {data.claims.map((c) => (
            <li key={c.id} className="flex items-center gap-4 px-4 py-3">
              <div className="min-w-0 flex-1">
                <Link
                  href={`/gems/review/?id=${c.id}`}
                  className="block truncate text-body-md-strong text-contrast hover:underline"
                >
                  {c.title}
                </Link>
                <p className="text-body-sm text-muted-foreground">
                  {formatDay(c.happenedOn)} ·{" "}
                  <ImageIcon className="inline size-3.5" /> {c.photoUrls.length}
                  {c.clubId !== clubId ? ` · ${c.clubName}` : ""}
                  {c.status === "REJECTED" && c.rejectReasonLabel
                    ? ` · ${c.rejectReasonLabel}`
                    : ""}
                </p>
              </div>
              <GemStatusBadge status={c.status} />
              <span className="w-10 text-right">
                <GemCount gems={c.gems} />
              </span>
              {c.canReview ? (
                <Button asChild size="sm">
                  <Link href={`/gems/review/?id=${c.id}`}>Review claim</Link>
                </Button>
              ) : c.canEditGems ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setEditing(c)}
                >
                  <PencilIcon />
                  Edit gems
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <EditGemsDialog
        claim={editing}
        onOpenChange={(o) => !o && setEditing(null)}
        onDone={() => {
          setEditing(null);
          load();
        }}
      />
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border bg-card p-3">
      <p className="text-heading-sm text-contrast">{value}</p>
      <p className="mt-1 text-body-sm">{label}</p>
    </div>
  );
}
