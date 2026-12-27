"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { MoreHorizontalIcon, PlusIcon, UsersRoundIcon } from "lucide-react";
import { toast } from "sonner";
import { ClubOptions } from "@/components/club-options";
import { FormError } from "@/components/form-error";
import { PageHeader } from "@/components/page-header";
import { ReasonDialog } from "@/components/reason-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { VolunteerAvatar, volunteerName } from "@/components/volunteer-badges";
import { canSeeVolunteers } from "@/lib/access";
import { api, errorMessage } from "@/lib/api";
import { useClubSide } from "@/lib/club-side";
import { useAuth } from "@/lib/auth";
import type {
  ClubListItem,
  ClubPosition,
  ClubPositionsPage,
  PositionStatus,
} from "@/lib/types";
import { AppointDialog } from "./appoint-dialog";
import { ClubLeads } from "./club-leads";

type Pending = { p: ClubPosition; status: "SUSPENDED" | "REMOVED" } | null;

export function ExcoHome() {
  const { user } = useAuth();
  const { pick } = useClubSide();
  const router = useRouter();
  const params = useSearchParams();
  const [loadedClubs, setClubs] = useState<ClubListItem[] | null>(null);
  const [page, setPage] = useState<ClubPositionsPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [appointing, setAppointing] = useState(false);
  const [pending, setPending] = useState<Pending>(null);
  const [tick, setTick] = useState(0);
  const reload = () => setTick((t) => t + 1);

  const allowed = user ? canSeeVolunteers(user) : false;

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
  const clubs = loadedClubs && pick(loadedClubs, requested);
  const clubId =
    clubs?.find((c) => c.id === requested)?.id ?? clubs?.[0]?.id ?? null;
  const selected = clubs?.find((c) => c.id === clubId) ?? null;
  const term = params.get("term");

  useEffect(() => {
    if (!clubId) return;
    const qs = term ? `?term=${term}` : "";
    api<ClubPositionsPage>(`/portal/clubs/${clubId}/positions${qs}`)
      .then((p) => {
        setPage(p);
        setError(null);
      })
      .catch((err) => setError(errorMessage(err)));
  }, [clubId, term, tick]);

  function setParam(key: string, value: string) {
    const qs = new URLSearchParams(params.toString());
    qs.set(key, value);
    if (key === "clubId") qs.delete("term");
    router.replace(`/exco/?${qs}`);
  }

  async function setStatus(
    p: ClubPosition,
    status: PositionStatus,
    reason?: string,
  ) {
    try {
      await api(`/portal/positions/${p.id}/status`, {
        method: "POST",
        body: { status, reason },
      });
      toast.success(
        status === "ACTIVE"
          ? `${volunteerName(p)} is reinstated`
          : status === "SUSPENDED"
            ? `${volunteerName(p)} is suspended as ${p.title}`
            : `${volunteerName(p)} is no longer ${p.title}`,
      );
      setPending(null);
      reload();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  if (!allowed) return null;

  const canAppoint = page?.canAppoint ?? page?.canManage ?? false;
  const exco = page?.items.filter((p) => p.kind === "EXCO") ?? [];
  const board = page?.items.filter((p) => p.kind === "BOARD") ?? [];

  return (
    <div className="mx-auto max-w-[1000px] space-y-6">
      <PageHeader
        title="Exco and board"
        description="Each chapter's officials for the year (Jan 1 to Dec 31). Appointed by the university club's President, or the chapter's coordinator, advisor or District Director."
        actions={
          <>
            {clubs && clubs.length > 1 && clubId ? (
              <div className="w-[240px]">
                <Select
                  value={clubId}
                  onValueChange={(v) => setParam("clubId", v)}
                >
                  <SelectTrigger aria-label="Chapter">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <ClubOptions clubs={clubs} />
                  </SelectContent>
                </Select>
              </div>
            ) : null}
            {page ? (
              <div className="w-[120px]">
                <Select
                  value={String(page.term)}
                  onValueChange={(v) => setParam("term", v)}
                >
                  <SelectTrigger aria-label="Term">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {page.terms.map((t) => (
                      <SelectItem key={t} value={String(t)}>
                        {t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
            {canAppoint ? (
              <Button onClick={() => setAppointing(true)}>
                <PlusIcon /> Appoint
              </Button>
            ) : null}
          </>
        }
      />
      <FormError message={error} />

      {selected ? (
        <ClubLeads
          key={selected.id}
          club={selected}
          canAppoint={user?.isSuperAdmin ?? false}
        />
      ) : null}

      {clubs && !clubId ? (
        <Empty
          title="No chapter yet"
          text="Officials show here once you lead a chapter."
        />
      ) : !page ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <>
          <p className="text-heading-sm text-contrast">
            {page.term} Exco of {page.clubName}
            {page.term === page.currentTerm ? (
              <Badge data-tone="brand" className="ml-2 align-middle">
                Current term
              </Badge>
            ) : page.term > page.currentTerm ? (
              <Badge data-tone="navy" className="ml-2 align-middle">
                Next term
              </Badge>
            ) : null}
          </p>
          {!page.canManage ? (
            <p className="text-body-sm text-muted-foreground">
              {canAppoint
                ? "You can appoint officials and remove the ones you appointed. Suspending anyone, or removing someone else's appointment, is for the coordinator, advisor or District Director."
                : "Only the university club's President, or the chapter's coordinator, advisor or District Director, can appoint officials."}
            </p>
          ) : null}
          {page.items.length ? (
            <>
              <Group
                title="Exco"
                items={exco}
                canManage={page.canManage}
                onReinstate={(p) => void setStatus(p, "ACTIVE")}
                onAsk={setPending}
              />
              <Group
                title="Board"
                items={board}
                canManage={page.canManage}
                onReinstate={(p) => void setStatus(p, "ACTIVE")}
                onAsk={setPending}
              />
            </>
          ) : (
            <Empty
              title={`No officials for ${page.term} yet`}
              text={
                canAppoint
                  ? "Appoint the chapter's Exco and board for this term."
                  : "Nobody has been appointed for this term yet."
              }
            />
          )}
        </>
      )}

      {clubId && page ? (
        <AppointDialog
          key={`${clubId}-${page.term}`}
          open={appointing}
          clubId={clubId}
          officials={page.items}
          terms={[page.currentTerm, page.currentTerm + 1]}
          defaultTerm={
            page.term >= page.currentTerm ? page.term : page.currentTerm
          }
          onOpenChange={setAppointing}
          onDone={() => {
            setAppointing(false);
            reload();
          }}
        />
      ) : null}
      <ReasonDialog
        open={!!pending}
        title={
          pending?.status === "SUSPENDED"
            ? `Suspend ${pending ? volunteerName(pending.p) : ""} as ${pending?.p.title}?`
            : `Remove ${pending ? volunteerName(pending.p) : ""} as ${pending?.p.title}?`
        }
        text={
          pending?.status === "SUSPENDED"
            ? "They keep the title but it shows as suspended until you reinstate them. They see your reason in the app."
            : "The position ends now and moves to their history. This can't be undone; appoint someone new if needed."
        }
        button={pending?.status === "SUSPENDED" ? "Suspend" : "Remove"}
        onOpenChange={(o) => !o && setPending(null)}
        onConfirm={(reason) =>
          pending
            ? setStatus(pending.p, pending.status, reason)
            : Promise.resolve()
        }
      />
    </div>
  );
}

function Group({
  title,
  items,
  canManage,
  onReinstate,
  onAsk,
}: {
  title: string;
  items: ClubPosition[];
  canManage: boolean;
  onReinstate: (p: ClubPosition) => void;
  onAsk: (p: Pending) => void;
}) {
  if (!items.length) return null;
  return (
    <section className="rounded-md border bg-card">
      <h2 className="border-b px-5 py-3 text-label-section text-contrast">
        {title}
      </h2>
      <ul className="divide-y">
        {items.map((p) => (
          <li key={p.id} className="flex items-center gap-4 px-5 py-3">
            <VolunteerAvatar name={p.name} photoUrl={p.photoUrl} verified={p.verified} size={40} />
            <div className="min-w-0 flex-1">
              <p className="text-body-md-strong text-contrast">{p.title}</p>
              <p className="text-body-sm text-muted-foreground">
                {volunteerName(p)}
                {p.phone ? ` · ${p.phone}` : ""}
              </p>
              {p.status !== "ACTIVE" && p.reason ? (
                <p className="text-body-sm text-muted-foreground">
                  Reason: {p.reason}
                </p>
              ) : null}
            </div>
            {p.status === "SUSPENDED" ? (
              <Badge data-tone="amber">Suspended</Badge>
            ) : p.status === "REMOVED" ? (
              <Badge data-tone="muted">Removed</Badge>
            ) : null}
            {(canManage || p.canRemove) && p.status !== "REMOVED" ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Actions for ${p.title}`}
                  >
                    <MoreHorizontalIcon />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {!canManage ? null : p.status === "ACTIVE" ? (
                    <DropdownMenuItem
                      onSelect={() => onAsk({ p, status: "SUSPENDED" })}
                    >
                      Suspend
                    </DropdownMenuItem>
                  ) : (
                    <DropdownMenuItem onSelect={() => onReinstate(p)}>
                      Reinstate
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem
                    variant="destructive"
                    onSelect={() => onAsk({ p, status: "REMOVED" })}
                  >
                    Remove
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Empty({ title, text }: { title: string; text: string }) {
  return (
    <div className="rounded-md border bg-card px-6 py-16 text-center">
      <UsersRoundIcon className="mx-auto mb-3 size-8 text-icon-subtle" />
      <p className="text-heading-sm text-contrast">{title}</p>
      <p className="mx-auto mt-1 max-w-[420px] text-body-md text-muted-foreground">
        {text}
      </p>
    </div>
  );
}
