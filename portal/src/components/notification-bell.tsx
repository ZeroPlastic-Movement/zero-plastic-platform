"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { BellIcon } from "lucide-react";
import { api } from "@/lib/api";
import { NOTIFICATIONS_CHANGED } from "@/lib/events";
import type { NotificationItem, NotificationPage } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { NotificationRow, splitByDay } from "@/components/notification-row";

const POLL_MS = 60_000;

/** Top bar bell: unread count, the latest alerts, Mark all read, See all notifications. */
export function NotificationBell() {
  const router = useRouter();
  const pathname = usePathname();
  const [page, setPage] = useState<NotificationPage | null>(null);
  const [open, setOpen] = useState(false);

  const load = useCallback(() => {
    api<NotificationPage>("/portal/notifications")
      .then(setPage)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    load();
    const timer = window.setInterval(load, POLL_MS);
    window.addEventListener(NOTIFICATIONS_CHANGED, load);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener(NOTIFICATIONS_CHANGED, load);
    };
  }, [load, pathname]);

  async function openItem(n: NotificationItem) {
    setOpen(false);
    if (!n.read) {
      await api(`/portal/notifications/${n.id}/read`, { method: "POST" }).catch(
        () => undefined,
      );
      window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));
    }
    if (n.link?.startsWith("/")) router.push(n.link);
  }

  async function markAll() {
    await api("/portal/notifications/read-all", { method: "POST" }).catch(
      () => undefined,
    );
    window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));
  }

  const unread = page?.unread ?? 0;
  const items = page?.items.slice(0, 8) ?? [];
  const { today, earlier } = splitByDay(items);

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className={cn(
            "relative size-11 rounded-full",
            unread > 0 &&
              "bg-destructive/10 text-destructive hover:bg-destructive/20 hover:text-destructive",
          )}
          aria-label={
            unread ? `Notifications, ${unread} unread` : "Notifications"
          }
        >
          <BellIcon className={cn("size-6", unread > 0 && "fill-current")} />
          {unread > 0 ? (
            <span className="absolute -top-2 -right-2 min-w-6 rounded-full border-2 border-background bg-destructive px-1 text-center text-xs leading-5 font-semibold text-white">
              {unread > 99 ? "99+" : unread}
            </span>
          ) : null}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[400px] p-0">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <p className="text-heading-sm text-contrast">Notifications</p>
          {unread > 0 ? (
            <button
              type="button"
              className="text-body-sm-strong text-primary hover:underline"
              onClick={() => void markAll()}
            >
              Mark all read
            </button>
          ) : null}
        </div>
        <div className="max-h-[420px] overflow-y-auto">
          {page && items.length === 0 ? (
            <p className="px-4 py-10 text-center text-body-md text-muted-foreground">
              You&apos;re all caught up.
            </p>
          ) : null}
          {today.length ? (
            <Section label="Today" items={today} onOpen={openItem} />
          ) : null}
          {earlier.length ? (
            <Section label="Earlier" items={earlier} onOpen={openItem} />
          ) : null}
        </div>
        <div className="border-t px-4 py-3 text-center">
          <Link
            href="/notifications/"
            className="text-body-sm-strong text-primary hover:underline"
            onClick={() => setOpen(false)}
          >
            See all notifications
          </Link>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Section({
  label,
  items,
  onOpen,
}: {
  label: string;
  items: NotificationItem[];
  onOpen: (n: NotificationItem) => void;
}) {
  return (
    <div>
      <p className="px-4 pt-3 pb-1 text-label-section text-muted-foreground uppercase">
        {label}
      </p>
      <ul>
        {items.map((n) => (
          <li key={n.id}>
            <NotificationRow item={n} compact onOpen={() => onOpen(n)} />
          </li>
        ))}
      </ul>
    </div>
  );
}
