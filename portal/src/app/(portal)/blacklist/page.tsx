"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { BanIcon } from "lucide-react";
import { toast } from "sonner";
import { FormError } from "@/components/form-error";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  VolunteerAvatar,
  formatDate,
  volunteerName,
} from "@/components/volunteer-badges";
import { canManageChapters } from "@/lib/access";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { BlacklistEntry } from "@/lib/types";

export default function BlacklistPage() {
  const { user } = useAuth();
  const router = useRouter();
  const [items, setItems] = useState<BlacklistEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const allowed = user ? canManageChapters(user) : false;

  useEffect(() => {
    if (user && !allowed) router.replace("/dashboard/");
  }, [user, allowed, router]);

  useEffect(() => {
    if (!allowed) return;
    api<BlacklistEntry[]>("/portal/blacklist")
      .then((r) => {
        setItems(r);
        setError(null);
      })
      .catch((err) => setError(errorMessage(err)));
  }, [allowed, tick]);

  async function lift(b: BlacklistEntry) {
    setBusy(b.userId);
    try {
      await api(`/portal/volunteers/${b.userId}/unblacklist`, {
        method: "POST",
      });
      toast.success(
        `${volunteerName(b)} can sign in again and pick a chapter.`,
      );
      setTick((t) => t + 1);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  if (!allowed) return null;

  return (
    <div className="mx-auto max-w-[1000px] space-y-6">
      <PageHeader
        title="Blacklist"
        description="Blacklisted Volunteers can't sign in to the app, join a chapter or RSVP. District Directors and the national team add and lift it from a Volunteer's profile."
      />
      <FormError message={error} />
      {!items ? (
        <Skeleton className="h-48 w-full" />
      ) : items.length ? (
        <ul className="divide-y rounded-md border bg-card">
          {items.map((b) => (
            <li key={b.userId} className="flex items-center gap-4 px-5 py-4">
              <VolunteerAvatar name={b.name} photoUrl={b.photoUrl} verified={b.verified} size={40} />
              <div className="min-w-0 flex-1">
                <p className="text-body-md-strong text-contrast">
                  {volunteerName(b)}
                </p>
                <p className="text-body-sm text-muted-foreground">
                  {[b.phone ?? b.email, b.districtName]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                <p className="mt-1 text-body-sm text-contrast">
                  Reason: {b.reason}
                </p>
                <p className="text-body-sm text-muted-foreground">
                  By {b.blacklistedBy ?? "a District Director"},{" "}
                  {formatDate(b.blacklistedAt)}
                </p>
              </div>
              <Button
                variant="outline"
                disabled={busy === b.userId}
                onClick={() => void lift(b)}
              >
                Lift blacklist
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="rounded-md border bg-card px-6 py-16 text-center">
          <BanIcon className="mx-auto mb-3 size-8 text-icon-subtle" />
          <p className="text-heading-sm text-contrast">Nobody is blacklisted</p>
        </div>
      )}
    </div>
  );
}
