"use client";

import { useCallback, useEffect, useState } from "react";
import { PlusIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { initials } from "@/components/app-sidebar";
import { FormError } from "@/components/form-error";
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
import { Skeleton } from "@/components/ui/skeleton";
import { api, errorMessage } from "@/lib/api";
import type { ClubSummary } from "@/lib/types";
import type { ClubLeader } from "../settings/co-leaders";
import { AppointLeadDialog, LEAD_LABEL, type LeadRole } from "./appoint-lead";

/**
 * The chapter's Coordinator and, for university clubs, its Advisor. Both have the same portal
 * access. Everyone who leads the chapter sees them; only the super admin changes them.
 */
export function ClubLeads({
  club,
  canAppoint,
}: {
  club: ClubSummary;
  canAppoint: boolean;
}) {
  const [leaders, setLeaders] = useState<ClubLeader[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [appointing, setAppointing] = useState<LeadRole | null>(null);
  const [removing, setRemoving] = useState<ClubLeader | null>(null);

  const load = useCallback(() => {
    api<{ leaders: ClubLeader[] }>(`/portal/clubs/${club.id}/leaders`)
      .then((res) => {
        setLeaders(res.leaders);
        setError(null);
      })
      .catch((err) => setError(errorMessage(err)));
  }, [club.id]);

  useEffect(load, [load]);

  async function remove(l: ClubLeader) {
    try {
      await api(`/portal/admin/clubs/${club.id}/leaders/${l.roleId}`, {
        method: "DELETE",
      });
      toast.success(
        `${l.name} is no longer ${LEAD_LABEL[l.isAdvisor ? "ADVISOR" : "COORDINATOR"]} of ${club.name}`,
      );
      load();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  if (error && !leaders) return <FormError message={error} />;
  if (!leaders) return <Skeleton className="h-40 w-full" />;

  const roles: LeadRole[] =
    club.type === "UNIVERSITY" ? ["COORDINATOR", "ADVISOR"] : ["COORDINATOR"];
  const removingRole =
    LEAD_LABEL[removing?.isAdvisor ? "ADVISOR" : "COORDINATOR"];

  return (
    <div className={roles.length > 1 ? "grid gap-4 md:grid-cols-2" : ""}>
      {roles.map((role) => {
        const people = leaders.filter((l) =>
          role === "ADVISOR" ? l.isAdvisor : l.isCoordinator,
        );
        return (
          <section
            key={role}
            aria-label={LEAD_LABEL[role]}
            className="rounded-md border bg-card"
          >
            <div className="flex items-center justify-between gap-3 border-b px-5 py-3">
              <h2 className="text-label-section text-contrast">
                {LEAD_LABEL[role]}
              </h2>
              {canAppoint && club.status === "ACTIVE" ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setAppointing(role)}
                >
                  <PlusIcon />
                  {`Appoint ${LEAD_LABEL[role]}`}
                </Button>
              ) : null}
            </div>
            {people.length ? (
              <ul className="divide-y">
                {people.map((l) => (
                  <li
                    key={l.roleId}
                    className="flex items-center gap-4 px-5 py-3"
                  >
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-body-sm-strong text-contrast">
                      {initials(l.name)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-body-md-strong text-contrast">
                        {l.name}
                        {l.accountStatus === "DISABLED"
                          ? " (account disabled)"
                          : ""}
                      </p>
                      <p className="text-body-sm break-words text-muted-foreground">
                        {[l.email, l.phone].filter(Boolean).join(" · ")}
                      </p>
                    </div>
                    {canAppoint ? (
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Remove ${l.name} as ${LEAD_LABEL[role]}`}
                        onClick={() => setRemoving(l)}
                      >
                        <Trash2Icon />
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-5 py-4 text-body-md text-muted-foreground">
                {canAppoint
                  ? `No ${LEAD_LABEL[role]} yet.`
                  : `No ${LEAD_LABEL[role]} yet. The super admin appoints one.`}
              </p>
            )}
          </section>
        );
      })}

      {appointing ? (
        <AppointLeadDialog
          club={club}
          role={appointing}
          onClose={() => setAppointing(null)}
          onDone={() => {
            setAppointing(null);
            load();
          }}
        />
      ) : null}
      <AlertDialog
        open={!!removing}
        onOpenChange={(o) => !o && setRemoving(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Remove {removing?.name} as {removingRole}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {removing?.isClubAdmin
                ? `They lose ${removingRole} access to ${club.name} now, but stay its club admin.`
                : `They lose access to ${club.name} in the portal now. They keep their portal account and any other role.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => removing && void remove(removing)}
            >
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
