"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { MegaphoneIcon, PlusIcon, SmartphoneIcon } from "lucide-react";
import { toast } from "sonner";
import { ClubOptions } from "@/components/club-options";
import { FormError } from "@/components/form-error";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { clubIds, isNational } from "@/lib/access";
import { api, errorMessage } from "@/lib/api";
import { useClubSide } from "@/lib/club-side";
import { useAuth } from "@/lib/auth";
import { NOTIFICATIONS_CHANGED } from "@/lib/events";
import type { ClubListItem, ClubMessage, ClubMessagesPage } from "@/lib/types";
import { ComposeDialog } from "./compose-dialog";
import { EveryoneMessages } from "./everyone-messages";
import { OldVolunteers } from "./old-volunteers";
import { RejectDialog } from "./reject-dialog";

type Tab = "sent" | "independent" | "approvals" | "everyone" | "old";

export function isApprover(user: {
  isSuperAdmin: boolean;
  roles: { isCoordinator: boolean; isAdvisor?: boolean }[];
}) {
  return (
    user.isSuperAdmin || user.roles.some((r) => r.isCoordinator || r.isAdvisor)
  );
}

export function canMessage(user: {
  isSuperAdmin: boolean;
  roles: { scope: string; scopeId: string | null }[];
}) {
  return (
    user.isSuperAdmin ||
    user.roles.some((r) => r.scope === "CLUB" || r.scope === "NATIONAL")
  );
}

function when(iso: string | null) {
  return iso
    ? new Date(iso).toLocaleString("en-GB", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";
}

function audienceText(m: ClubMessage) {
  return m.audience === "ALL"
    ? m.club
      ? "All volunteers"
      : "All Independent Volunteers"
    : `Going to ${m.project?.title ?? "a project"}`;
}

export function MessagesHome() {
  const { user } = useAuth();
  const { pick } = useClubSide();
  const router = useRouter();
  const params = useSearchParams();
  const [clubs, setClubs] = useState<ClubListItem[] | null>(null);
  const [loaded, setLoaded] = useState<{
    path: string;
    page: ClubMessagesPage;
  } | null>(null);
  const [approvals, setApprovals] = useState<ClubMessage[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [composing, setComposing] = useState(params.get("new") === "1");
  const [rejecting, setRejecting] = useState<ClubMessage | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const allowed = user ? canMessage(user) : false;
  const approver = user ? isApprover(user) : false;
  const headOffice = user ? isNational(user) : false;
  // A national team member without a club of their own only messages Independent Volunteers.
  const hasClubs = user ? user.isSuperAdmin || clubIds(user).length > 0 : false;
  const tab: Tab =
    headOffice && (params.get("tab") === "independent" || !hasClubs)
      ? "independent"
      : params.get("tab") === "everyone" && user?.isSuperAdmin
        ? "everyone"
        : params.get("tab") === "old" && user?.isSuperAdmin
          ? "old"
          : params.get("tab") === "approvals" && approver
            ? "approvals"
            : "sent";
  const own = user ? clubIds(user) : [];

  useEffect(() => {
    if (user && !allowed) router.replace("/dashboard/");
  }, [user, allowed, router]);

  useEffect(() => {
    if (!allowed) return;
    api<ClubListItem[]>("/portal/clubs")
      .then(setClubs)
      .catch((err) => setError(errorMessage(err)));
  }, [allowed]);

  const requested = params.get("clubId");
  const sendable = pick(
    clubs?.filter((c) => user?.isSuperAdmin || own.includes(c.id)) ?? [],
    requested,
  );
  const clubId =
    sendable.find((c) => c.id === requested)?.id ?? sendable[0]?.id ?? null;

  const [tick, setTick] = useState(0);
  const reload = () => setTick((t) => t + 1);

  const path =
    tab === "independent"
      ? "/portal/volunteers/without-club/messages"
      : clubId
        ? `/portal/clubs/${clubId}/messages`
        : null;
  // Only the messages of the list that is open now, not of the one before.
  const page = loaded?.path === path ? loaded?.page : undefined;

  useEffect(() => {
    if (!path) return;
    api<ClubMessagesPage>(path)
      .then((p) => {
        setLoaded({ path, page: p });
        setError(null);
      })
      .catch((err) => setError(errorMessage(err)));
  }, [path, tick]);

  useEffect(() => {
    if (!approver) return;
    api<ClubMessage[]>("/portal/message-approvals")
      .then(setApprovals)
      .catch((err) => setError(errorMessage(err)));
  }, [approver, tick]);

  function setParam(key: string, value: string) {
    const qs = new URLSearchParams(params.toString());
    qs.set(key, value);
    router.replace(`/messages/?${qs}`);
  }

  async function approve(m: ClubMessage) {
    setBusy(m.id);
    try {
      const done = await api<ClubMessage>(`/portal/messages/${m.id}/approve`, {
        method: "POST",
      });
      toast.success(
        `Sent to ${done.recipients} volunteer${done.recipients === 1 ? "" : "s"}`,
      );
      reload();
      window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  if (!allowed) return null;
  const waitingCount = approvals?.length ?? 0;

  return (
    <div className="mx-auto max-w-[1000px] space-y-6">
      <PageHeader
        title="Messages"
        description={
          tab === "everyone"
            ? "Send important news to every Volunteer in the app. Only super admins can see and use this."
            : tab === "old"
              ? "One email to the old app's Volunteers who haven't joined the new app. Only super admins can see and use this."
              : tab === "independent"
                ? "Messages from the head office to Volunteers without a club."
                : "Send news and updates to your chapter's Volunteers. Push messages reach their phones once the chapter's coordinator or advisor approves them."
        }
        actions={
          tab === "everyone" || tab === "old" ? null : (
            <>
              {tab !== "independent" && sendable.length > 1 && clubId ? (
                <div className="w-[240px]">
                  <Select
                    value={clubId}
                    onValueChange={(v) => setParam("clubId", v)}
                  >
                    <SelectTrigger aria-label="Chapter">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <ClubOptions clubs={sendable} />
                    </SelectContent>
                  </Select>
                </div>
              ) : null}
              {page?.canSend ? (
                <Button onClick={() => setComposing(true)}>
                  <PlusIcon /> New message
                </Button>
              ) : null}
            </>
          )
        }
      />
      <FormError message={error} />

      {approver || (headOffice && hasClubs) ? (
        <Tabs value={tab} onValueChange={(v) => setParam("tab", v)}>
          <TabsList>
            <TabsTrigger value="sent">
              {user?.isSuperAdmin ? "Chapters" : "Sent"}
            </TabsTrigger>
            {headOffice ? (
              <TabsTrigger value="independent">
                Independent Volunteers
              </TabsTrigger>
            ) : null}
            {approver ? (
              <TabsTrigger value="approvals">
                To approve{waitingCount ? ` (${waitingCount})` : ""}
              </TabsTrigger>
            ) : null}
            {user?.isSuperAdmin ? (
              <>
                <TabsTrigger value="everyone">All Volunteers</TabsTrigger>
                <TabsTrigger value="old">Old Volunteers</TabsTrigger>
              </>
            ) : null}
          </TabsList>
        </Tabs>
      ) : null}

      {tab === "everyone" ? (
        <EveryoneMessages />
      ) : tab === "old" ? (
        <OldVolunteers />
      ) : tab === "sent" || tab === "independent" ? (
        !path && clubs ? (
          <Empty
            title="No chapter yet"
            text="Messages show here once you lead a chapter."
          />
        ) : !page ? (
          <Skeleton className="h-64 w-full" />
        ) : (
          <>
            <p className="text-body-sm text-muted-foreground">
              {tab === "independent"
                ? "Sent straight away, without approval. Suspended Volunteers don't get them."
                : page.coordinators.length
                  ? `Push messages are approved by ${page.coordinators.join(", ")}.`
                  : "This chapter has no coordinator or advisor yet, so the super admin approves push messages."}
            </p>
            {page.items.length ? (
              <ul className="space-y-3">
                {page.items.map((m) => (
                  <MessageCard key={m.id} m={m} />
                ))}
              </ul>
            ) : (
              <Empty
                title="No messages yet"
                text={
                  tab === "independent"
                    ? "Send your first message to Independent Volunteers."
                    : "Send your first message to your chapter's Volunteers."
                }
              />
            )}
          </>
        )
      ) : !approvals ? (
        <Skeleton className="h-64 w-full" />
      ) : approvals.length ? (
        <ul className="space-y-3">
          {approvals.map((m) => (
            <MessageCard key={m.id} m={m} showClub>
              <div className="mt-4 flex items-center justify-between gap-3 border-t pt-4">
                <span className="text-body-sm text-muted-foreground">
                  Goes to {m.recipientsNow ?? 0} volunteer
                  {m.recipientsNow === 1 ? "" : "s"} as a push and in the app
                </span>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    disabled={busy === m.id}
                    onClick={() => setRejecting(m)}
                  >
                    Reject
                  </Button>
                  <Button
                    disabled={busy === m.id}
                    onClick={() => void approve(m)}
                  >
                    Approve and send
                  </Button>
                </div>
              </div>
            </MessageCard>
          ))}
        </ul>
      ) : (
        <Empty
          title="Nothing to approve"
          text="Push messages from the chapters you coordinate show here."
        />
      )}

      {path ? (
        <ComposeDialog
          key={path}
          open={composing}
          onOpenChange={setComposing}
          clubId={tab === "independent" ? null : clubId}
          canApprove={page?.canApprove ?? false}
          onSent={() => {
            reload();
          }}
        />
      ) : null}
      <RejectDialog
        message={rejecting}
        onOpenChange={(o) => !o && setRejecting(null)}
        onDone={() => {
          setRejecting(null);
          reload();
          window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));
        }}
      />
    </div>
  );
}

function MessageCard({
  m,
  showClub = false,
  children,
}: {
  m: ClubMessage;
  showClub?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <li className="rounded-md border bg-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-heading-sm text-contrast">{m.title}</p>
          <p className="mt-1 text-body-sm text-muted-foreground">
            {showClub && m.club ? `${m.club.name} · ` : ""}
            {audienceText(m)} · by {m.createdBy ?? "a leader"},{" "}
            {when(m.createdAt)}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {m.push ? (
            <Badge data-tone="navy">
              <SmartphoneIcon /> Push
            </Badge>
          ) : null}
          {m.status === "SENT" ? (
            <Badge data-tone="brand">Sent to {m.recipients}</Badge>
          ) : m.status === "WAITING_APPROVAL" ? (
            <Badge data-tone="amber">Waiting for approval</Badge>
          ) : (
            <Badge data-tone="muted">Not approved</Badge>
          )}
        </div>
      </div>
      <p className="mt-3 text-body-md whitespace-pre-line text-contrast">
        {m.body}
      </p>
      {m.status === "REJECTED" && m.rejectReason ? (
        <p className="mt-3 rounded-sm bg-muted px-3 py-2 text-body-sm text-contrast">
          <strong>{m.reviewedBy ?? "Coordinator"}:</strong> {m.rejectReason}
        </p>
      ) : null}
      {children}
    </li>
  );
}

function Empty({ title, text }: { title: string; text: string }) {
  return (
    <div className="rounded-md border bg-card px-6 py-16 text-center">
      <MegaphoneIcon className="mx-auto mb-3 size-8 text-icon-subtle" />
      <p className="text-heading-sm text-contrast">{title}</p>
      <p className="mx-auto mt-1 max-w-[420px] text-body-md text-muted-foreground">
        {text}
      </p>
    </div>
  );
}
