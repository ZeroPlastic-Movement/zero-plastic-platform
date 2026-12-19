"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Building2Icon,
  HouseIcon,
  LogOutIcon,
  MapIcon,
  UserCogIcon,
} from "lucide-react";
import { canManageChapters, isNational } from "@/lib/access";
import { cn } from "@/lib/utils";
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

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  show: (user: PortalUser) => boolean;
}

// More items (Projects, Reports, Volunteers, Settings) arrive with their build steps.
const NAV: NavItem[] = [
  {
    href: "/dashboard/",
    label: "Dashboard",
    icon: HouseIcon,
    show: () => true,
  },
  {
    href: "/chapters/",
    label: "Chapters",
    icon: Building2Icon,
    show: canManageChapters,
  },
  { href: "/districts/", label: "Districts", icon: MapIcon, show: isNational },
  {
    href: "/admin/users/",
    label: "Portal users",
    icon: UserCogIcon,
    show: (u) => u.isSuperAdmin,
  },
];

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return (
    (parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")
  ).toUpperCase();
}

export function AppSidebar({ user }: { user: PortalUser }) {
  const pathname = usePathname();
  const { signOut } = useAuth();

  return (
    <aside className="sticky top-0 flex h-screen w-[260px] shrink-0 flex-col bg-sidebar text-sidebar-foreground">
      <div className="px-8 pt-10 pb-12">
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
      <nav className="flex-1 px-4" aria-label="Main">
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
                    "flex items-center gap-3 rounded-sm px-4 py-2.5 text-body-md transition-colors hover:bg-sidebar-accent",
                    active
                      ? "font-semibold text-sidebar-primary"
                      : "text-sidebar-foreground",
                  )}
                >
                  <Icon className="size-6" />
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <div className="border-t border-sidebar-border p-4">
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
