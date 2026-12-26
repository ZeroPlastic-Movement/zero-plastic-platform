"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDownIcon, LogOutIcon, SettingsIcon } from "lucide-react";
import { nav as t } from "@/lib/i18n/en";
import { settingsFor } from "@/lib/nav";
import { cn, initials } from "@/lib/utils";
import { roleLabel, useAuth } from "@/lib/auth";
import type { PortalUser } from "@/lib/types";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ClubSideSwitch } from "@/components/club-side-switch";
import { NotificationBell } from "@/components/notification-bell";

/**
 * Top of every page: active or pending clubs on the left; on the right settings, alerts and the signed-in person. On narrow
 * screens the settings links move into the person's menu.
 */
export function TopBar({ user }: { user: PortalUser }) {
  const pathname = usePathname();
  const { signOut } = useAuth();
  const settings = settingsFor(user);

  return (
    <header className="sticky top-0 z-30 flex min-h-16 shrink-0 flex-wrap items-center justify-end gap-x-2 border-b bg-background px-3 sm:px-10 lg:gap-x-4">
      <ClubSideSwitch />
      {settings.length > 0 ? (
        <nav aria-label="Settings" className="hidden items-center gap-1 lg:flex">
          {settings.map((item) => {
            const active = pathname.startsWith(item.href);
            return (
              <Link
                key={item.key}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex items-center gap-2 rounded-sm px-3 py-2 whitespace-nowrap transition-colors hover:bg-muted",
                  active ? "font-semibold text-contrast" : "text-foreground",
                )}
              >
                <SettingsIcon className="size-4" />
                <span className="text-body-sm">{t[item.key]}</span>
              </Link>
            );
          })}
        </nav>
      ) : null}
      <NotificationBell />
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={`Account: ${user.name}, ${roleLabel(user)}`}
          className="flex min-w-0 items-center gap-2 rounded-sm p-1 text-left hover:bg-muted"
        >
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-sidebar text-body-sm-strong text-sidebar-primary">
            {initials(user.name)}
          </span>
          <span className="hidden max-w-44 min-w-0 lg:block">
            <span className="block truncate text-body-sm-strong text-contrast">
              {user.name}
            </span>
            <span className="block truncate text-xs text-muted-foreground">
              {roleLabel(user)}
            </span>
          </span>
          <ChevronDownIcon className="hidden size-4 shrink-0 text-muted-foreground lg:block" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <DropdownMenuLabel className="font-normal">
            <span className="block truncate text-body-sm-strong text-contrast">
              {user.name}
            </span>
            <span className="block truncate text-body-sm text-muted-foreground">
              {roleLabel(user)}
            </span>
            <span className="block truncate text-body-sm text-muted-foreground">
              {user.email}
            </span>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          {settings.map((item) => (
            <DropdownMenuItem key={item.key} asChild className="lg:hidden">
              <Link href={item.href}>
                <SettingsIcon />
                {t[item.key]}
              </Link>
            </DropdownMenuItem>
          ))}
          <DropdownMenuItem onSelect={() => void signOut()}>
            <LogOutIcon />
            Sign out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  );
}
