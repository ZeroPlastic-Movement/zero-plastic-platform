"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import {
  AwardIcon,
  BanIcon,
  BriefcaseIcon,
  Building2Icon,
  ClipboardCheckIcon,
  GemIcon,
  FileSignatureIcon,
  TrophyIcon,
  GiftIcon,
  HeartPulseIcon,
  ListChecksIcon,
  HandshakeIcon,
  HouseIcon,
  InboxIcon,
  LogOutIcon,
  MapIcon,
  MegaphoneIcon,
  SettingsIcon,
  UserCogIcon,
  UsersIcon,
  UsersRoundIcon,
} from "lucide-react";
import {
  canManageChapters,
  canSeeVolunteers,
  clubIds,
  isNational,
  projectIds,
} from "@/lib/access";
import { api } from "@/lib/api";
import { VOLUNTEERS_CHANGED } from "@/lib/events";
import { cn } from "@/lib/utils";
import { roleLabel, useAuth } from "@/lib/auth";
import type { ClubGemsPage, ClubVolunteerPage, PortalUser } from "@/lib/types";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  show: (user: PortalUser) => boolean;
}

const NAV: NavItem[] = [
  {
    href: "/dashboard/",
    label: "Dashboard",
    icon: HouseIcon,
    show: () => true,
  },
  {
    href: "/projects/",
    label: "Projects",
    icon: BriefcaseIcon,
    show: (u) => canSeeVolunteers(u) || projectIds(u).length > 0,
  },
  {
    href: "/volunteers/",
    label: "Volunteers",
    icon: UsersIcon,
    show: canSeeVolunteers,
  },
  {
    href: "/gems/",
    label: "Gems",
    icon: GemIcon,
    show: canSeeVolunteers,
  },
  {
    href: "/exco/",
    label: "Exco and board",
    icon: UsersRoundIcon,
    show: canSeeVolunteers,
  },
  {
    href: "/partners/",
    label: "Partners",
    icon: HandshakeIcon,
    show: canSeeVolunteers,
  },
  {
    href: "/messages/",
    label: "Messages",
    icon: MegaphoneIcon,
    show: (u) =>
      u.isSuperAdmin ||
      u.roles.some((r) => r.scope === "CLUB" || r.isCoordinator),
  },
  {
    href: "/reports/",
    label: "Reports",
    icon: ClipboardCheckIcon,
    show: (u) => canSeeVolunteers(u) || projectIds(u).length > 0,
  },
  {
    href: "/chapters/",
    label: "Chapters",
    icon: Building2Icon,
    show: canManageChapters,
  },
  {
    href: "/points-approvals/",
    label: "Points approvals",
    icon: AwardIcon,
    show: canManageChapters,
  },
  {
    href: "/blacklist/",
    label: "Blacklist",
    icon: BanIcon,
    show: canManageChapters,
  },
  { href: "/districts/", label: "Districts", icon: MapIcon, show: isNational },
  {
    href: "/retention/",
    label: "Retention",
    icon: HeartPulseIcon,
    show: canSeeVolunteers,
  },
  {
    href: "/volunteer-of-the-month/",
    label: "Volunteer of the month",
    icon: TrophyIcon,
    show: canManageChapters,
  },
  {
    href: "/letters/",
    label: "Letters",
    icon: FileSignatureIcon,
    show: canSeeVolunteers,
  },
  {
    href: "/gem-table/",
    label: "Gem table",
    icon: ListChecksIcon,
    show: (u) => u.isSuperAdmin,
  },
  {
    href: "/rewards/",
    label: "Rewards",
    icon: GiftIcon,
    show: (u) => u.isSuperAdmin,
  },
  {
    href: "/founder-inbox/",
    label: "Founder inbox",
    icon: InboxIcon,
    show: (u) => u.isSuperAdmin,
  },
  {
    href: "/admin/users/",
    label: "Portal users",
    icon: UserCogIcon,
    show: (u) => u.isSuperAdmin,
  },
];

/** Sidebar badge: Volunteers waiting for approval in a chapter leader's own chapter. */
function useApprovalsWaiting(user: PortalUser, pathname: string): number {
  const [count, setCount] = useState(0);
  const [tick, setTick] = useState(0);
  const own = clubIds(user);
  const clubId = own.length === 1 ? own[0] : null;
  useEffect(() => {
    const bump = () => setTick((t) => t + 1);
    window.addEventListener(VOLUNTEERS_CHANGED, bump);
    return () => window.removeEventListener(VOLUNTEERS_CHANGED, bump);
  }, []);
  useEffect(() => {
    if (!clubId) return;
    let stale = false;
    api<ClubVolunteerPage>(
      `/portal/clubs/${clubId}/volunteers?status=PENDING&pageSize=1`,
    )
      .then((r) => {
        if (!stale) setCount(r.approvalsWaiting);
      })
      .catch(() => undefined);
    return () => {
      stale = true;
    };
  }, [clubId, pathname, tick]);
  return clubId ? count : 0;
}

/** Sidebar badge: gem claims waiting in a chapter leader's own chapter. */
function useClaimsWaiting(user: PortalUser, pathname: string): number {
  const [count, setCount] = useState(0);
  const own = clubIds(user);
  const clubId = own.length === 1 ? own[0] : null;
  useEffect(() => {
    if (!clubId) return;
    let stale = false;
    api<ClubGemsPage>(`/portal/clubs/${clubId}/gems?pageSize=1`)
      .then((r) => {
        if (!stale) setCount(r.metrics.claimsWaiting);
      })
      .catch(() => undefined);
    return () => {
      stale = true;
    };
  }, [clubId, pathname]);
  return clubId ? count : 0;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return (
    (parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")
  ).toUpperCase();
}

export function AppSidebar({ user }: { user: PortalUser }) {
  const pathname = usePathname();
  const { signOut } = useAuth();
  const approvals = useApprovalsWaiting(user, pathname);
  const claims = useClaimsWaiting(user, pathname);

  return (
    <aside className="sticky top-0 flex h-screen w-[260px] shrink-0 flex-col bg-sidebar text-sidebar-foreground">
      <div className="shrink-0 px-8 pt-8 pb-8">
        <Link href="/dashboard/" aria-label="Dashboard">
          <Image
            src="/logo-light.png"
            alt="Zero Plastic Movement"
            width={150}
            height={78}
            priority
          />
        </Link>
      </div>
      <nav className="min-h-0 flex-1 overflow-y-auto px-4" aria-label="Main">
        <ul className="space-y-1">
          {NAV.filter((item) => item.show(user)).map((item) => {
            const active =
              pathname === item.href || pathname.startsWith(item.href);
            const Icon = item.icon;
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex items-center gap-3 rounded-sm px-4 py-2 text-body-md transition-colors hover:bg-sidebar-accent",
                    active
                      ? "font-semibold text-sidebar-primary"
                      : "text-sidebar-foreground",
                  )}
                >
                  <Icon className="size-6" />
                  <span className="flex-1">{item.label}</span>
                  {item.href === "/volunteers/" && approvals > 0 ? (
                    <span
                      className="min-w-6 rounded-full bg-sidebar-primary px-2 py-0.5 text-center text-body-sm-strong text-sidebar-primary-foreground"
                      aria-label={`${approvals} waiting for approval`}
                    >
                      {approvals}
                    </span>
                  ) : null}
                  {item.href === "/gems/" && claims > 0 ? (
                    <span
                      className="min-w-6 rounded-full bg-sidebar-primary px-2 py-0.5 text-center text-body-sm-strong text-sidebar-primary-foreground"
                      aria-label={`${claims} gem claims waiting`}
                    >
                      {claims}
                    </span>
                  ) : null}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      {canSeeVolunteers(user) ? (
        <div className="shrink-0 px-4 py-2">
          <Link
            href="/settings/"
            aria-current={
              pathname.startsWith("/settings/") ? "page" : undefined
            }
            className={cn(
              "flex items-center gap-3 rounded-sm px-4 py-2 text-body-md transition-colors hover:bg-sidebar-accent",
              pathname.startsWith("/settings/")
                ? "font-semibold text-sidebar-primary"
                : "text-sidebar-foreground",
            )}
          >
            <SettingsIcon className="size-6" />
            Club Settings
          </Link>
        </div>
      ) : null}
      <div className="shrink-0 border-t border-sidebar-border p-4">
        <DropdownMenu>
          <DropdownMenuTrigger className="flex w-full items-center gap-3 rounded-sm p-2 text-left hover:bg-sidebar-accent">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-sidebar-primary text-body-md-strong text-sidebar-primary-foreground">
              {initials(user.name)}
            </span>
            <span className="min-w-0">
              <span className="block truncate text-body-md-strong">
                {user.name}
              </span>
              <span className="block truncate text-body-sm text-sidebar-primary">
                {roleLabel(user)}
              </span>
            </span>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" className="w-56">
            <DropdownMenuLabel className="truncate font-normal text-muted-foreground">
              {user.email}
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => void signOut()}>
              <LogOutIcon />
              Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </aside>
  );
}
