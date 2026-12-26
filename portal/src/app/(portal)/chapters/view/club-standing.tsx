"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api, errorMessage } from "@/lib/api";
import type { ClubDetails } from "@/lib/types";

/** Super admin only: whether this club is one of the active clubs or still pending. */
export function ClubStanding({
  club,
  onSaved,
}: {
  club: ClubDetails;
  onSaved: (c: ClubDetails) => void;
}) {
  const [saving, setSaving] = useState(false);
  const performing = Boolean(club.performing);

  async function change() {
    setSaving(true);
    try {
      await api("/portal/clubs/performing", {
        method: "PUT",
        body: { clubIds: [club.id], performing: !performing },
      });
      onSaved({ ...club, performing: !performing });
      toast.success(
        performing
          ? `${club.name} moved to Pending clubs. Volunteers can still join.`
          : `${club.name} moved to Active clubs`,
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
          {performing ? "Active club" : "Pending club"}
        </h2>
        <p className="mt-1 text-body-sm text-muted-foreground">
          {performing
            ? "Listed first in your club lists."
            : "Not performing yet, so it is kept apart from your active clubs. This doesn't stop Volunteers joining."}{" "}
          Only you, the super admin, see this.
        </p>
      </div>
      <Button
        variant={performing ? "outline" : "default"}
        disabled={saving}
        onClick={() => void change()}
      >
        {performing ? "Move to pending" : "Make active"}
      </Button>
    </section>
  );
}
