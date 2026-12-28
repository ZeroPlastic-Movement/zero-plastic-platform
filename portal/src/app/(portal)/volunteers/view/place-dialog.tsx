"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ClubOptions } from "@/components/club-options";
import { FormError } from "@/components/form-error";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { api, errorMessage } from "@/lib/api";
import type { ClubListItem } from "@/lib/types";

/** The head office places a Volunteer without a club in one, in any district. */
export function PlaceDialog({
  userId,
  name,
  onClose,
}: {
  userId: string;
  name: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const [clubs, setClubs] = useState<ClubListItem[] | null>(null);
  const [clubId, setClubId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api<ClubListItem[]>("/portal/clubs?status=ACTIVE")
      .then(setClubs)
      .catch((err) => setError(errorMessage(err)));
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const placed = await api<{ clubId: string; membershipId: string }>(
        `/portal/volunteers/${userId}/place`,
        { method: "POST", body: { toClubId: clubId } },
      );
      const club = clubs?.find((c) => c.id === clubId);
      toast.success(`${name} is now in ${club?.name ?? "the club"}`);
      router.replace(
        `/volunteers/view/?clubId=${placed.clubId}&id=${placed.membershipId}`,
      );
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-[520px]">
        <form onSubmit={onSubmit} className="space-y-6" noValidate>
          <DialogHeader>
            <DialogTitle className="text-heading-md">
              Place {name} in a club
            </DialogTitle>
            <DialogDescription>
              They join the club straight away and keep their points, gems and
              projects. They get an alert, and can still change club in the app.
            </DialogDescription>
          </DialogHeader>
          <FormError message={error} />
          <div className="space-y-2">
            <Label htmlFor="place-club">Club</Label>
            <Select value={clubId} onValueChange={setClubId} disabled={!clubs}>
              <SelectTrigger id="place-club">
                <SelectValue
                  placeholder={clubs ? "Pick a club" : "Loading clubs…"}
                />
              </SelectTrigger>
              <SelectContent>
                <ClubOptions clubs={clubs ?? []} />
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={saving || !clubId}>
              {saving ? "Placing…" : "Place in club"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
