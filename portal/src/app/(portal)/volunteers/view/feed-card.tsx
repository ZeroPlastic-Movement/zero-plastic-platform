"use client";

import { useState } from "react";
import { toast } from "sonner";
import { ReasonDialog } from "@/components/reason-dialog";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { formatDate } from "@/components/volunteer-badges";
import { api, errorMessage } from "@/lib/api";
import type { FeedStatus } from "@/lib/types";

/** Hide a Volunteer from the app's Feed, with a reason. The Volunteer can't undo it. */
export function FeedCard({
  clubId,
  membershipId,
  name,
  feed,
  canChange,
  onChange,
}: {
  clubId: string;
  membershipId: string;
  name: string;
  feed: FeedStatus;
  canChange: boolean;
  onChange: (feed: FeedStatus) => void;
}) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const hidden = feed.hiddenByStaff;

  async function save(body: { show: boolean; reason?: string }) {
    setBusy(true);
    try {
      const next = await api<FeedStatus>(
        `/portal/clubs/${clubId}/volunteers/${membershipId}/feed`,
        { method: "PUT", body },
      );
      onChange(next);
      setAsking(false);
      toast.success(
        !body.show
          ? `${name} is hidden from the Feed`
          : next.shows
            ? `${name} shows in the Feed again`
            : `${name} can show in the Feed again`,
      );
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <aside className="h-fit space-y-3 rounded-md border bg-card p-4">
      <div className="flex items-center justify-between gap-2 px-2">
        <h2 className="text-label-section text-contrast">Feed in the app</h2>
        <Badge data-tone={feed.shows ? "success" : "amber"}>
          {feed.shows ? "Shown" : "Hidden"}
        </Badge>
      </div>
      {canChange ? (
        <div className="flex items-center justify-between gap-3 px-2">
          <label
            htmlFor="feed-switch"
            className="text-body-md-strong text-contrast"
          >
            Show in the Feed
          </label>
          <Switch
            id="feed-switch"
            checked={!hidden}
            disabled={busy}
            onCheckedChange={(on) =>
              on ? void save({ show: true }) : setAsking(true)
            }
          />
        </div>
      ) : null}
      <div className="space-y-1 px-2 text-body-sm text-muted-foreground">
        {hidden ? (
          <>
            <p>
              Hidden{hidden.by ? ` by ${hidden.by}` : ""} on{" "}
              {formatDate(hidden.at)}.
            </p>
            {hidden.reason ? <p>Reason: {hidden.reason}</p> : null}
            <p>They can&apos;t turn it back on in the app.</p>
          </>
        ) : feed.shows ? (
          <p>
            Volunteers they&apos;ve met at a project see their photo, name,
            marks and projects.
          </p>
        ) : feed.ownChoice === false ? (
          <p>They switched it off themselves in the app.</p>
        ) : (
          <p>
            Under 18, or no birthday given. They stay hidden until they switch
            it on in the app.
          </p>
        )}
      </div>
      <ReasonDialog
        open={asking}
        title={`Hide ${name} from the Feed?`}
        text="Nobody sees their photo, name or projects in the app's Feed, and they can't turn it back on. Leaders of this chapter can see your reason here."
        button="Hide from the Feed"
        onOpenChange={setAsking}
        onConfirm={(reason) => save({ show: false, reason })}
      />
    </aside>
  );
}
