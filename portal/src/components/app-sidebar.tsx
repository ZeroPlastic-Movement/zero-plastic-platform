"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { ChevronDownIcon, LogOutIcon, SettingsIcon } from "lucide-react";
import { canManageChapters, canSeeVolunteers, clubIds } from "@/lib/access";
import { api } from "@/lib/api";
import { VOLUNTEERS_CHANGED } from "@/lib/events";
import { nav as t } from "@/lib/i18n/en";
import { navFor, type NavItem } from "@/lib/nav";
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

const COLLAPSED_KEY = "zp.nav.collapsed";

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

function readCollapsed(): string[] {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? "[]");
  } catch {
    return [];
  }
}

function isActive(pathname: string, item: NavItem) {
  return pathname === item.href || pathname.startsWith(item.href);
}

function NavLink({
  item,
  active,
  badge,
}: {
  item: NavItem;
  active: boolean;
  badge: number;
}) {
  const Icon = item.icon;
  return (
    <li>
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
        <Icon className="size-5" />
        <span className="flex-1">{t[item.key]}</span>
        {badge > 0 ? (
          <span
            className="min-w-6 rounded-full bg-sidebar-primary px-2 py-0.5 text-center text-body-sm-strong text-sidebar-primary-foreground"
            aria-label={`${badge} waiting`}
          >
            {badge}
          </span>
        ) : null}
      </Link>
    </li>
  );
}

export function AppSidebar({ user }: { user: PortalUser }) {
  const pathname = usePathname();
  const { signOut } = useAuth();
  const approvals = useApprovalsWaiting(user, pathname);
  const claims = useClaimsWaiting(user, pathname);
  const [collapsed, setCollapsed] = useState<string[]>(readCollapsed);
  const toggle = (key: string) =>
    setCollapsed((c) => {
      const next = c.includes(key) ? c.filter((k) => k !== key) : [...c, key];
      try {
        localStorage.setItem(COLLAPSED_KEY, JSON.stringify(next));
      } catch {
        // private mode: just don't remember
      }
      return next;
    });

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
        {navFor(user).map((section, i) => {
          const open =
            !section.key ||
            !collapsed.includes(section.key) ||
            section.items.some((item) => isActive(pathname, item));
          return (
            <div key={section.key ?? i} className={section.key ? "mt-4" : ""}>
              {section.key ? (
                <button
                  type="button"
                  onClick={() => toggle(section.key!)}
                  aria-expanded={open}
                  className="flex w-full items-center justify-between rounded-sm px-4 py-1 text-body-sm-strong tracking-wide text-sidebar-foreground/60 uppercase hover:text-sidebar-foreground"
                >
                  {t[section.key]}
                  <ChevronDownIcon
                    className={cn(
                      "size-4 transition-transform",
                      open ? "" : "-rotate-90",
                    )}
                  />
                </button>
              ) : null}
              {open ? (
                <ul className="mt-1 space-y-0.5">
                  {section.items.map((item) => (
                    <NavLink
                      key={item.key}
                      item={item}
                      active={isActive(pathname, item)}
                      badge={
                        item.key === "volunteers"
                          ? approvals
                          : item.key === "gems"
                            ? claims
                            : 0
                      }
                    />
                  ))}
                </ul>
              ) : null}
            </div>
          );
        })}
      </nav>
      {canManageChapters(user) ? (
        <div className="shrink-0 px-4 pt-2">
          <Link
            href="/district-settings/"
            aria-current={
              pathname.startsWith("/district-settings/") ? "page" : undefined
            }
            className={cn(
              "flex items-center gap-3 rounded-sm px-4 py-2 text-body-md transition-colors hover:bg-sidebar-accent",
              pathname.startsWith("/district-settings/")
                ? "font-semibold text-sidebar-primary"
                : "text-sidebar-foreground",
            )}
          >
            <SettingsIcon className="size-5" />
            District Settings
          </Link>
        </div>
      ) : null}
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
            <SettingsIcon className="size-5" />
            {t.clubSettings}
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
