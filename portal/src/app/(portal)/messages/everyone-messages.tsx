"use client";

import { useEffect, useState } from "react";
import { MegaphoneIcon, PlusIcon, SmartphoneIcon } from "lucide-react";
import { FormError } from "@/components/form-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api, errorMessage } from "@/lib/api";
import type { MovementMessage, MovementMessagesPage } from "@/lib/types";
import { EveryoneDialog } from "./everyone-dialog";

// Messages to every Volunteer with the app. Super admin only (the API checks it too).

/** Phone alerts still running after this long were interrupted (e.g. the server restarted). */
const STUCK_AFTER_MS = 15 * 60 * 1000;

export const people = (n: number) =>
  `${n.toLocaleString("en")} Volunteer${n === 1 ? "" : "s"}`;

function when(iso: string) {
  return new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function phoneStatus(m: MovementMessage, now: number) {
  if (m.pushDoneAt)
    return `Phone alerts sent to ${(m.pushAccepted ?? 0).toLocaleString("en")} of ${(m.pushPhones ?? 0).toLocaleString("en")} phones`;
  return now - new Date(m.sentAt).getTime() < STUCK_AFTER_MS
    ? "Sending phone alerts…"
    : "Phone alerts were interrupted, so some phones may have missed it. It's still in everyone's app.";
}

export function EveryoneMessages() {
  const [page, setPage] = useState<MovementMessagesPage | null>(null);
  const [loadedAt, setLoadedAt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [writing, setWriting] = useState(false);
  const [tick, setTick] = useState(0);
  const reload = () => setTick((t) => t + 1);

  useEffect(() => {
    let stale = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    api<MovementMessagesPage>("/portal/admin/messages")
      .then((p) => {
        if (stale) return;
        const now = Date.now();
        setPage(p);
        setLoadedAt(now);
        setError(null);
        // Look again while phone alerts are going out.
        const sending = p.items.some(
          (m) =>
            !m.pushDoneAt &&
            now - new Date(m.sentAt).getTime() < STUCK_AFTER_MS,
        );
        if (sending) timer = setTimeout(reload, 4000);
      })
      .catch((err) => !stale && setError(errorMessage(err)));
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [tick]);

  return (
    <div className="space-y-6">
      <FormError message={error} />
      {!page ? (
        error ? null : (
          <Skeleton className="h-64 w-full" />
        )
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-md border bg-card p-5">
            <div>
              <p className="text-heading-sm text-contrast">
                {people(page.reach.volunteers)} in the app
              </p>
              <p className="mt-1 text-body-sm text-muted-foreground">
                {page.reach.withPhone.toLocaleString("en")} will also get an
                alert on their phone. The rest have signed out, or have alerts
                turned off.
              </p>
            </div>
            <Button
              disabled={!page.reach.volunteers}
              onClick={() => setWriting(true)}
            >
              <PlusIcon /> Message all Volunteers
            </Button>
          </div>
          {page.items.length ? (
            <ul className="space-y-3">
              {page.items.map((m) => (
                <li key={m.id} className="rounded-md border bg-card p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-heading-sm text-contrast">{m.title}</p>
                      <p className="mt-1 text-body-sm text-muted-foreground">
                        All Volunteers · by {m.createdBy ?? "a super admin"},{" "}
                        {when(m.sentAt)}
                      </p>
                    </div>
                    <Badge data-tone="brand">
                      Sent to {m.recipients.toLocaleString("en")}
                    </Badge>
                  </div>
                  <p className="mt-3 text-body-md break-words whitespace-pre-line text-contrast">
                    {m.body}
                  </p>
                  <p className="mt-3 flex items-center gap-2 text-body-sm text-muted-foreground">
                    <SmartphoneIcon className="size-4 shrink-0" />
                    {phoneStatus(m, loadedAt)}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <div className="rounded-md border bg-card px-6 py-16 text-center">
              <MegaphoneIcon className="mx-auto mb-3 size-8 text-icon-subtle" />
              <p className="text-heading-sm text-contrast">No messages yet</p>
              <p className="mx-auto mt-1 max-w-[420px] text-body-md text-muted-foreground">
                Messages you send to all Volunteers show here.
              </p>
            </div>
          )}
        </>
      )}
      {page ? (
        <EveryoneDialog
          open={writing}
          onOpenChange={setWriting}
          reach={page.reach}
          onSent={reload}
        />
      ) : null}
    </div>
  );
}
