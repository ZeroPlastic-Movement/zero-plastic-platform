"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AwardIcon } from "lucide-react";
import { toast } from "sonner";
import { FormError } from "@/components/form-error";
import { PageHeader } from "@/components/page-header";
import { ReasonDialog } from "@/components/reason-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { VolunteerAvatar, formatDate } from "@/components/volunteer-badges";
import { canManageChapters } from "@/lib/access";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { NOTIFICATIONS_CHANGED } from "@/lib/events";
import type { BonusAward } from "@/lib/types";

export default function PointsApprovalsPage() {
  const { user } = useAuth();
  const router = useRouter();
  const [data, setData] = useState<{
    waiting: BonusAward[];
    recent: BonusAward[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<BonusAward | null>(null);
  const [tick, setTick] = useState(0);
  const allowed = user ? canManageChapters(user) : false;

  useEffect(() => {
    if (user && !allowed) router.replace("/dashboard/");
  }, [user, allowed, router]);

  useEffect(() => {
    if (!allowed) return;
    api<{ waiting: BonusAward[]; recent: BonusAward[] }>(
      "/portal/bonus-approvals",
    )
      .then((r) => {
        setData(r);
        setError(null);
      })
      .catch((err) => setError(errorMessage(err)));
  }, [allowed, tick]);

  function done(msg: string) {
    toast.success(msg);
    setTick((t) => t + 1);
    window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));
  }

  async function approve(b: BonusAward) {
    setBusy(b.id);
    try {
      await api(`/portal/bonus-points/${b.id}/approve`, { method: "POST" });
      done(`${b.points} points added for ${b.name ?? "the Volunteer"}`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function reject(reason: string) {
    if (!rejecting) return;
    try {
      await api(`/portal/bonus-points/${rejecting.id}/reject`, {
        method: "POST",
        body: { reason },
      });
      setRejecting(null);
      done("Not approved. The coordinator is told why.");
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  if (!allowed) return null;

  return (
    <div className="mx-auto max-w-[1000px] space-y-6">
      <PageHeader
        title="Points approvals"
        description="Coordinators can give Volunteers extra points by hand. More than 100 at once waits here for you."
      />
      <FormError message={error} />
      {!data ? (
        <Skeleton className="h-48 w-full" />
      ) : (
        <>
          {data.waiting.length ? (
            <ul className="space-y-3">
              {data.waiting.map((b) => (
                <Card key={b.id} b={b}>
                  <div className="mt-4 flex justify-end gap-2 border-t pt-4">
                    <Button
                      variant="outline"
                      disabled={busy === b.id}
                      onClick={() => setRejecting(b)}
                    >
                      Reject
                    </Button>
                    <Button
                      disabled={busy === b.id}
                      onClick={() => void approve(b)}
                    >
                      Approve {b.points} points
                    </Button>
                  </div>
                </Card>
              ))}
            </ul>
          ) : (
            <div className="rounded-md border bg-card px-6 py-16 text-center">
              <AwardIcon className="mx-auto mb-3 size-8 text-icon-subtle" />
              <p className="text-heading-sm text-contrast">
                Nothing to approve
              </p>
            </div>
          )}
          {data.recent.length ? (
            <section className="space-y-3">
              <h2 className="text-heading-sm text-contrast">
                Recently reviewed
              </h2>
              <ul className="space-y-3">
                {data.recent.map((b) => (
                  <Card key={b.id} b={b} />
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}
      <ReasonDialog
        open={!!rejecting}
        title={`Reject ${rejecting?.points ?? ""} points?`}
        text="The points aren't added. The coordinator who gave them sees your reason."
        button="Reject"
        onOpenChange={(o) => !o && setRejecting(null)}
        onConfirm={reject}
      />
    </div>
  );
}

function Card({ b, children }: { b: BonusAward; children?: React.ReactNode }) {
  return (
    <li className="rounded-md border bg-card p-5">
      <div className="flex items-start gap-4">
        <VolunteerAvatar name={b.name} photoUrl={b.photoUrl} verified={b.verified} size={40} />
        <div className="min-w-0 flex-1">
          <p className="text-body-md-strong text-contrast">
            {b.name ?? "Volunteer"} · {b.club?.name ?? "No club"}
          </p>
          <p className="text-body-sm text-muted-foreground">
            By {b.createdBy ?? "a coordinator"}, {formatDate(b.createdAt)}
          </p>
          {b.projectName || b.project ? (
            <p className="mt-2 text-body-md-strong text-contrast">
              {b.projectName ?? b.project?.title ?? "Untitled project"}
              {b.projectDate ? `, ${formatDate(b.projectDate)}` : ""}
            </p>
          ) : null}
          <p className="mt-1 text-body-md text-contrast">{b.reason}</p>
          {b.status === "REJECTED" && b.rejectReason ? (
            <p className="mt-2 text-body-sm text-muted-foreground">
              Not approved by {b.reviewedBy ?? "the District Director"}:{" "}
              {b.rejectReason}
            </p>
          ) : null}
        </div>
        <div className="flex flex-col items-end gap-2">
          <span className="text-heading-sm text-contrast">+{b.points}</span>
          {b.status === "ADDED" ? (
            <Badge data-tone="brand">Approved</Badge>
          ) : b.status === "REJECTED" ? (
            <Badge data-tone="muted">Not approved</Badge>
          ) : b.status === "REVERSED" ? (
            <Badge data-tone="danger">Project suspended</Badge>
          ) : (
            <Badge data-tone="amber">Waiting</Badge>
          )}
        </div>
      </div>
      {children}
    </li>
  );
}
