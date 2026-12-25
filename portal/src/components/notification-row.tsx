"use client";

import {
  BellIcon,
  BriefcaseIcon,
  ClipboardCheckIcon,
  GemIcon,
  HistoryIcon,
  UsersIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import type { NotificationItem } from "@/lib/types";

const ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  PROJECT_SUBMITTED: BriefcaseIcon,
  PROJECT_REVIEWED: BriefcaseIcon,
  PROJECT_TOMORROW: BriefcaseIcon,
  REPORT_SUBMITTED: ClipboardCheckIcon,
  REPORT_REVIEWED: ClipboardCheckIcon,
  REPORT_DUE: ClipboardCheckIcon,
  GEM_CLAIM_NEW: GemIcon,
  VOLUNTEER_JOINED: UsersIcon,
  VOLUNTEER_WAITING: UsersIcon,
  STUDENT_ID_WAITING: UsersIcon,
  OLD_APP_REQUEST: HistoryIcon,
};

/** "Today" is the calendar day in the viewer's time zone. */
export function splitByDay(items: NotificationItem[]) {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  return {
    today: items.filter((n) => new Date(n.createdAt) >= start),
    earlier: items.filter((n) => new Date(n.createdAt) < start),
  };
}

export function timeAgo(iso: string, now = Date.now()): string {
  const mins = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000));
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days} d ago`;
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function NotificationRow({
  item,
  compact = false,
  onOpen,
}: {
  item: NotificationItem;
  compact?: boolean;
  onOpen: () => void;
}) {
  const Icon = ICONS[item.type] ?? BellIcon;
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "flex w-full items-start gap-3 text-left transition-colors hover:bg-muted",
        compact ? "px-4 py-3" : "px-5 py-4",
        !item.read && "bg-primary/5",
      )}
    >
      <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-icon-subtle">
        <Icon className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span
            className={cn(
              "truncate text-body-md text-contrast",
              !item.read && "font-semibold",
            )}
          >
            {item.title}
          </span>
          {item.needsAction ? (
            <Badge data-tone="amber" className="shrink-0">
              Needs action
            </Badge>
          ) : null}
        </span>
        <span
          className={cn(
            "block text-body-sm text-muted-foreground",
            compact && "line-clamp-2",
          )}
        >
          {item.body}
        </span>
        <span className="mt-1 block text-body-sm text-muted-foreground">
          {timeAgo(item.createdAt)}
        </span>
      </span>
      {!item.read ? (
        <span
          className="mt-2 size-2 shrink-0 rounded-full bg-primary"
          aria-label="Unread"
        />
      ) : null}
    </button>
  );
}
