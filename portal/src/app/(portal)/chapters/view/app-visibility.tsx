"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { api, errorMessage } from "@/lib/api";
import type { ClubDetails } from "@/lib/types";

/** University and school clubs: whether Volunteers can find and join this club in the app (super admin only). */
export function AppVisibility({
  club,
  canEdit,
  onSaved,
}: {
  club: ClubDetails;
  canEdit: boolean;
  onSaved: (c: ClubDetails) => void;
}) {
  const [saving, setSaving] = useState(false);

  async function change(shown: boolean) {
    setSaving(true);
    try {
      await api("/portal/clubs/shown-in-app", {
        method: "PUT",
        body: { clubIds: [club.id], shown },
      });
      onSaved({ ...club, shownInApp: shown });
      toast.success(
        shown
          ? `${club.name} can now be seen in the app`
          : `${club.name} hidden from the app`,
      );
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="flex flex-wrap items-center justify-between gap-4 rounded-md border bg-card p-6">
      <div className="max-w-[720px]">
        <h2 className="text-heading-sm text-contrast">
          {club.shownInApp ? "Shown in the app" : "Hidden from the app"}
        </h2>
        <p className="mt-1 text-body-sm text-muted-foreground">
          {club.shownInApp
            ? "Volunteers can find and join this club in the app."
            : "New Volunteers can't find or join this club in the app. Volunteers already in it keep their club, points and projects."}
          {canEdit ? "" : " Only the super admin can change this."}
        </p>
      </div>
      {canEdit ? (
        <Switch
          aria-label={`Show ${club.name} in the app`}
          checked={club.shownInApp}
          disabled={saving}
          onCheckedChange={(on) => void change(on)}
        />
      ) : null}
    </section>
  );
}
