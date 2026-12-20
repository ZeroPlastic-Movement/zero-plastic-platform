"use client";

import Link from "next/link";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { AttentionItem, Engagement } from "@/lib/types";

const SL_OFFSET = 330 * 60 * 1000;

export function currentMonth(): string {
  const d = new Date(Date.now() + SL_OFFSET);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function shiftMonth(key: string, by: number): string {
  const [y, m] = key.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function monthLabel(key: string, style: "long" | "short" = "long") {
  const [y, m] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-GB", {
    month: style,
    year: style === "long" ? "numeric" : undefined,
    timeZone: "UTC",
  });
}

/** Month filter with previous and next (no months after the current one). */
export function MonthPicker({
  month,
  onChange,
}: {
  month: string;
  onChange: (m: string) => void;
}) {
  const atLatest = month >= currentMonth();
  return (
    <div className="flex items-center gap-1 rounded-md border bg-card p-1">
      <Button
        variant="ghost"
        size="icon"
        aria-label="Previous month"
        onClick={() => onChange(shiftMonth(month, -1))}
      >
        <ChevronLeftIcon />
      </Button>
      <span className="min-w-[132px] text-center text-body-md-strong text-contrast">
        {monthLabel(month)}
      </span>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Next month"
        disabled={atLatest}
        onClick={() => onChange(shiftMonth(month, 1))}
      >
        <ChevronRightIcon />
      </Button>
    </div>
  );
}

const fmt = (n: number) => n.toLocaleString("en-GB");

/** Change against last month, as a percentage (hidden when last month was 0). */
function Delta({
  now,
  prev,
  month,
}: {
  now: number;
  prev: number;
  month: string;
}) {
  if (!prev) return null;
  const pct = Math.round(((now - prev) / prev) * 100);
  return (
    <span
      className={cn(
        "text-body-sm-strong",
        pct >= 0 ? "text-primary-pressed" : "text-muted-foreground",
      )}
    >
      {pct >= 0 ? "+" : ""}
      {pct}% vs {monthLabel(shiftMonth(month, -1), "short")}
    </span>
  );
}

export function MetricCard({
  label,
  value,
  unit,
  hint,
  prev,
  month,
}: {
  label: string;
  value: number;
  unit?: string;
  hint?: React.ReactNode;
  prev?: number;
  month?: string;
}) {
  return (
    <div className="rounded-md border bg-card p-5">
      <p className="text-body-sm text-muted-foreground">{label}</p>
      <p className="mt-2 text-heading-lg text-contrast">
        {fmt(value)}
        {unit ? <span className="ml-1 text-heading-sm">{unit}</span> : null}
      </p>
      <p className="mt-1 min-h-5 text-body-sm text-muted-foreground">
        {prev !== undefined && month ? (
          <Delta now={value} prev={prev} month={month} />
        ) : null}
        {hint}
      </p>
    </div>
  );
}

/** "Needs attention" / "Waiting for you" strip. Hides when empty. */
export function AttentionStrip({
  title,
  items,
}: {
  title: string;
  items: AttentionItem[];
}) {
  if (!items.length) return null;
  return (
    <section className="rounded-md border border-warning/40 bg-warning-light/40">
      <p className="flex items-center gap-2 border-b border-warning/30 px-5 py-3 text-body-md-strong text-contrast">
        <TriangleAlertIcon className="size-5 text-warning" />
        {title}
      </p>
      <ul className="divide-y divide-warning/20">
        {items.map((it) => (
          <li
            key={it.kind}
            className="flex items-center justify-between gap-4 px-5 py-3"
          >
            <div className="min-w-0">
              <p className="text-body-md-strong text-contrast">{it.text}</p>
              {it.detail ? (
                <p className="truncate text-body-sm text-muted-foreground">
                  {it.detail}
                </p>
              ) : null}
            </div>
            <Button asChild variant="outline" size="sm">
              <Link href={it.link}>{it.action ?? "View"}</Link>
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

// Engagement: an ordered scale, so one hue from strong to faint (sequential).
const ENGAGEMENT = [
  {
    key: "active",
    label: "Active",
    range: "last 30 days",
    color: "var(--primary)",
  },
  {
    key: "slowing",
    label: "Slowing",
    range: "31 to 60 days",
    color: "color-mix(in oklab, var(--primary) 45%, white)",
  },
  {
    key: "inactive",
    label: "Inactive",
    range: "60+ days",
    color: "var(--border)",
  },
] as const;

export function EngagementCard({ engagement }: { engagement: Engagement }) {
  const total = engagement.total || 1;
  const activePct = Math.round((engagement.active / total) * 100);
  return (
    <section className="rounded-md border bg-card p-5">
      <div className="flex items-baseline justify-between">
        <h2 className="text-heading-sm text-contrast">Volunteer engagement</h2>
        <span className="text-body-sm text-muted-foreground">As of today</span>
      </div>
      <p className="mt-3 text-heading-lg text-contrast">
        {engagement.total ? `${activePct}%` : "–"}
        <span className="ml-2 text-body-md text-muted-foreground">active</span>
      </p>
      <div
        className="mt-3 flex h-3 gap-0.5 overflow-hidden rounded-full"
        role="img"
        aria-label={ENGAGEMENT.map(
          (e) => `${e.label} ${engagement[e.key]}`,
        ).join(", ")}
      >
        {engagement.total ? (
          ENGAGEMENT.map((e) =>
            engagement[e.key] ? (
              <span
                key={e.key}
                title={`${e.label} (${e.range}): ${engagement[e.key]}`}
                style={{ flexGrow: engagement[e.key], background: e.color }}
              />
            ) : null,
          )
        ) : (
          <span className="flex-1 bg-muted" />
        )}
      </div>
      <ul className="mt-4 space-y-2">
        {ENGAGEMENT.map((e) => (
          <li key={e.key} className="flex items-center gap-2 text-body-sm">
            <span
              className="size-3 rounded-sm border"
              style={{ background: e.color }}
            />
            <span className="flex-1 text-contrast">
              {e.label}{" "}
              <span className="text-muted-foreground">· {e.range}</span>
            </span>
            <span className="text-body-sm-strong text-contrast">
              {fmt(engagement[e.key])}
            </span>
          </li>
        ))}
      </ul>
      {engagement.slippingSoon ? (
        <p className="mt-4 rounded-sm bg-muted px-3 py-2 text-body-sm text-contrast">
          <strong>Slipping soon:</strong> {engagement.slippingSoon} volunteer
          {engagement.slippingSoon === 1 ? "" : "s"} hit 60 days this week
        </p>
      ) : null}
      <p className="mt-3 text-body-sm text-muted-foreground">
        Last activity is an RSVP, check-in or gem claim.
      </p>
    </section>
  );
}

/** Simple bar chart for one measure over months, with values on hover and the latest labelled. */
export function MonthBars({
  title,
  unit,
  data,
}: {
  title: string;
  unit: string;
  data: { month: string; value: number }[];
}) {
  const max = Math.max(...data.map((d) => d.value), 1);
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <p className="text-body-md-strong text-contrast">{title}</p>
        <p className="text-body-sm text-muted-foreground">Last 6 months</p>
      </div>
      <div className="mt-3 flex h-32 items-end gap-3 border-b">
        {data.map((d, i) => (
          <div
            key={d.month}
            className="group relative flex h-full flex-1 flex-col justify-end"
          >
            <span className="pointer-events-none absolute -top-1 left-1/2 z-10 hidden -translate-x-1/2 -translate-y-full rounded-sm bg-brand-dark px-2 py-1 text-body-sm whitespace-nowrap text-white group-hover:block">
              {monthLabel(d.month)}: {fmt(d.value)} {unit}
            </span>
            {i === data.length - 1 && d.value ? (
              <span className="mb-1 text-center text-body-sm-strong text-contrast">
                {fmt(d.value)}
              </span>
            ) : null}
            <span
              className="rounded-t-[4px] bg-primary transition-opacity group-hover:opacity-80"
              style={{
                height: `${(d.value / max) * 100}%`,
                minHeight: d.value ? 2 : 0,
              }}
            />
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-3">
        {data.map((d) => (
          <span
            key={d.month}
            className="flex-1 text-center text-body-sm text-muted-foreground"
          >
            {monthLabel(d.month, "short")}
          </span>
        ))}
      </div>
    </div>
  );
}

export function timeAgoShort(iso: string, now = Date.now()) {
  const mins = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000));
  if (mins < 60) return `${Math.max(mins, 1)} min ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h} hour${h === 1 ? "" : "s"} ago`;
  const d = Math.round(h / 24);
  if (d === 1) return "Yesterday";
  return `${d} days ago`;
}
