"use client";

import { useCallback, useEffect, useState } from "react";
import { Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { ReasonDialog } from "@/components/reason-dialog";
import { Button } from "@/components/ui/button";
import { formatDate, volunteerName } from "@/components/volunteer-badges";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { BonusAward, VolunteerWithClub } from "@/lib/types";
import { GivePointsDialog } from "./view/give-points-dialog";

/** The head office gives extra points to a Volunteer without a club, and sees the ones given before. */
export function NoClubPoints({
  volunteer,
  onClose,
  onChanged,
}: {
  volunteer: VolunteerWithClub;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { user } = useAuth();
  const [given, setGiven] = useState<BonusAward[]>([]);
  const [deleting, setDeleting] = useState<BonusAward | null>(null);
  const name = volunteerName(volunteer);

  const load = useCallback(() => {
    api<BonusAward[]>(`/portal/volunteers/${volunteer.userId}/bonus-points`)
      .then(setGiven)
      .catch((err) => toast.error(errorMessage(err)));
  }, [volunteer.userId]);
  useEffect(load, [load]);

  if (deleting) {
    return (
      <ReasonDialog
        open
        title={`Delete ${deleting.points} extra points?`}
        text={`${deleting.projectName ?? "Extra points"} (${deleting.reason}). The points leave ${name}'s total and level, and the certificate is withdrawn if the total drops under 500. ${name} gets an alert with your reason. This can't be undone.`}
        button="Delete points"
        onOpenChange={(o) => !o && setDeleting(null)}
        onConfirm={async (reason) => {
          try {
            await api(`/portal/bonus-points/${deleting.id}/delete`, {
              method: "POST",
              body: { reason },
            });
            toast.success(`${deleting.points} extra points deleted`);
            setDeleting(null);
            load();
            onChanged();
          } catch (err) {
            toast.error(errorMessage(err));
          }
        }}
      />
    );
  }

  return (
    <GivePointsDialog
      open
      clubId={null}
      userId={volunteer.userId}
      name={name}
      districtLevel
      onOpenChange={(o) => !o && onClose()}
      onDone={() => {
        onChanged();
        onClose();
      }}
    >
      {given.length > 0 ? (
        <div className="space-y-2">
          <p className="text-label-section text-contrast">
            Extra points given before
          </p>
          <ul className="max-h-[180px] divide-y overflow-y-auto rounded-md border">
            {given.map((b) => (
              <li key={b.id} className="flex items-center gap-3 px-4 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-body-md text-contrast">
                    {b.projectName ?? b.reason}
                  </p>
                  <p className="text-body-sm text-muted-foreground">
                    {b.club?.name ?? "Head office"}
                    {b.createdBy ? `, ${b.createdBy}` : ""} ·{" "}
                    {formatDate(b.createdAt)}
                  </p>
                </div>
                <span className="text-body-md-strong text-contrast">
                  +{b.points.toLocaleString()}
                </span>
                {user?.isSuperAdmin && b.status === "ADDED" ? (
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Delete ${b.points} extra points`}
                    title="Delete these extra points"
                    onClick={() => setDeleting(b)}
                  >
                    <Trash2Icon className="text-error" />
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </GivePointsDialog>
  );
}
