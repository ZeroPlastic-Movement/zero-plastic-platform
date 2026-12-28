"use client";

import { useState } from "react";
import { BadgeCheckIcon, ShieldXIcon } from "lucide-react";
import { toast } from "sonner";
import { ReasonDialog } from "@/components/reason-dialog";
import { api, errorMessage } from "@/lib/api";
import type { Verification } from "@/lib/types";
import { ActionButton } from "./profile-parts";

/** The head office verifies one Volunteer after checking them, in a club or not, or takes that back. */
export function VerifyByHand({
  userId,
  name,
  verification,
  onDone,
}: {
  userId: string;
  name: string;
  verification: Verification;
  onDone: () => void;
}) {
  const [open, setOpen] = useState(false);
  const byHand = verification.method === "BY_HAND";
  // Verified by a rule or as a student: nothing to do by hand.
  if (verification.verified && !byHand) return null;

  async function save(text: string) {
    try {
      await api(
        `/portal/volunteers/${userId}/${byHand ? "unverify" : "verify"}`,
        {
          method: "POST",
          body: byHand ? { reason: text } : { note: text },
        },
      );
      toast.success(
        byHand ? `Verification of ${name} taken back` : `${name} is verified`,
      );
      setOpen(false);
      onDone();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <>
      <ActionButton
        icon={byHand ? ShieldXIcon : BadgeCheckIcon}
        onClick={() => setOpen(true)}
      >
        {byHand ? "Take back verification" : "Verify Volunteer"}
      </ActionButton>
      {byHand ? (
        <ReasonDialog
          open={open}
          title={`Take back ${name}’s verification?`}
          text={`They lose the verified tick, unless they have checked in at ${verification.checkInsNeeded} projects by now. They get an alert with your reason.`}
          button="Take back"
          onOpenChange={setOpen}
          onConfirm={save}
        />
      ) : (
        <ReasonDialog
          open={open}
          title={`Verify ${name}?`}
          text={`They get the verified tick now, without the ${verification.checkInsNeeded} project check-ins. Your comment stays on this page with your name. Leaders see it, the Volunteer doesn’t.`}
          label="Comment: what did you check?"
          button="Verify"
          destructive={false}
          onOpenChange={setOpen}
          onConfirm={save}
        />
      )}
    </>
  );
}
