"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { SettingsIcon } from "lucide-react";
import { AlertSwitches } from "@/components/alert-switches";
import { FormError } from "@/components/form-error";
import { PageHeader } from "@/components/page-header";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { canSeeVolunteers, clubIds } from "@/lib/access";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { ClubDetails, ClubListItem } from "@/lib/types";
import { CoLeaders } from "./co-leaders";
import { ClubProfileForm } from "./club-profile-form";

type Tab = "profile" | "co-leaders" | "notifications";

export function ClubSettings() {
  const { user } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const allowed = user ? canSeeVolunteers(user) : false;

  const [clubs, setClubs] = useState<ClubListItem[] | null>(null);
  const [club, setClub] = useState<ClubDetails | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>(
    params.get("tab") === "co-leaders"
      ? "co-leaders"
      : params.get("tab") === "notifications"
        ? "notifications"
        : "profile",
  );
  const [dirty, setDirty] = useState(false);
  const [pendingTab, setPendingTab] = useState<Tab | null>(null);
  const [formKey, setFormKey] = useState(0);

  useEffect(() => {
    if (user && !allowed) router.replace("/dashboard/");
  }, [user, allowed, router]);

  useEffect(() => {
    if (!allowed) return;
    api<ClubListItem[]>("/portal/clubs")
      .then(setClubs)
      .catch((err) => setError(errorMessage(err)));
  }, [allowed]);

  // Chapter shown: the one in the link, else the user's own chapter, else the first one they can see.
  const requested = params.get("clubId");
  const own = user ? clubIds(user) : [];
  const chosen =
    clubs?.find((c) => c.id === requested) ??
    clubs?.find((c) => own.includes(c.id)) ??
    clubs?.[0] ??
    null;
  const clubId = chosen?.id ?? null;

  useEffect(() => {
    if (!clubId) return;
    let stale = false;
    api<ClubDetails>(`/portal/clubs/${clubId}`)
      .then((c) => {
        if (stale) return;
        setClub(c);
        setError(null);
      })
      .catch((err) => {
        if (!stale) setError(errorMessage(err));
      });
    return () => {
      stale = true;
    };
  }, [clubId]);

  // Leaving the page with unsaved changes asks first (design: Club Settings 2).
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function changeTab(next: string) {
    const t = next as Tab;
    if (t === tab) return;
    if (dirty) setPendingTab(t);
    else setTab(t);
  }

  function pickChapter(id: string) {
    if (dirty && !window.confirm("Discard your unsaved changes?")) return;
    setDirty(false);
    setClub(null);
    router.replace(`/settings/?clubId=${id}`);
  }

  if (!allowed) return null;

  if (clubs && clubs.length === 0) {
    return (
      <div className="mx-auto max-w-[900px] space-y-6">
        <PageHeader title="Club Settings" />
        <div className="rounded-md border bg-card px-6 py-16 text-center">
          <SettingsIcon className="mx-auto mb-3 size-8 text-icon-subtle" />
          <p className="text-heading-sm text-contrast">No chapter yet</p>
          <p className="mx-auto mt-1 max-w-[420px] text-body-md text-muted-foreground">
            Club Settings show here once you lead a chapter.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[900px] space-y-6">
      <PageHeader
        title="Club Settings"
        description={
          club ? `${club.name} · ${club.district.name} district` : " "
        }
        actions={
          clubs && clubs.length > 1 && clubId ? (
            <div className="w-[260px]">
              <Select value={clubId} onValueChange={pickChapter}>
                <SelectTrigger aria-label="Chapter">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {clubs.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null
        }
      />
      <FormError message={error} />

      <Tabs value={tab} onValueChange={changeTab}>
        <TabsList>
          <TabsTrigger value="profile">Club profile</TabsTrigger>
          <TabsTrigger value="co-leaders">Co-leaders</TabsTrigger>
          <TabsTrigger value="notifications">Notifications</TabsTrigger>
        </TabsList>
        <TabsContent value="profile" className="mt-4">
          {club ? (
            <ClubProfileForm
              key={`${club.id}-${formKey}`}
              club={club}
              onSaved={(c) => {
                setClub(c);
                setDirty(false);
              }}
              onDirtyChange={setDirty}
            />
          ) : (
            <Skeleton className="h-96 w-full" />
          )}
        </TabsContent>
        <TabsContent value="co-leaders" className="mt-4">
          {clubId ? (
            <CoLeaders clubId={clubId} />
          ) : (
            <Skeleton className="h-64 w-full" />
          )}
        </TabsContent>
        <TabsContent value="notifications" className="mt-4 space-y-4">
          <p className="text-body-md text-muted-foreground">
            Alerts for this chapter&apos;s leaders. Pick in-app or email for
            yourself on the{" "}
            <Link href="/notifications/" className="text-primary underline">
              Notifications
            </Link>{" "}
            page.
          </p>
          {clubId ? (
            <AlertSwitches
              key={clubId}
              path={`/portal/clubs/${clubId}/alerts`}
            />
          ) : (
            <Skeleton className="h-64 w-full" />
          )}
        </TabsContent>
      </Tabs>

      <AlertDialog
        open={pendingTab !== null}
        onOpenChange={(o) => !o && setPendingTab(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>You have unsaved changes</AlertDialogTitle>
            <AlertDialogDescription>
              Your changes to the club profile aren&apos;t saved yet. Discard
              them, or stay and save them first.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                setDirty(false);
                setFormKey((k) => k + 1);
                if (pendingTab) setTab(pendingTab);
                setPendingTab(null);
              }}
            >
              Discard changes
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
