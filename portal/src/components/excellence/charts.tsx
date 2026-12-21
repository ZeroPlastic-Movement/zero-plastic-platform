"use client";

// Small SVG charts for the Project Excellence pages (no chart library in the portal).
// Every chart has a text alternative: a title and the values in an accessible list.

import { BADGE_COLOURS, CLASSIFICATION_NAMES, fmtScore } from "@/lib/excellence";
import { cn } from "@/lib/utils";

const NAVY = "#082E45";
const LIME = "#8BBA35";
const GRID = "#E3E8EC";

export function ClassificationBadge({
  classification,
  className,
}: {
  classification: string | null | undefined;
  className?: string;
}) {
  if (!classification) {
    return (
      <span className={cn("inline-flex items-center rounded-full border px-2.5 py-0.5 text-body-sm-strong text-muted-foreground", className)}>
        Not evaluated
      </span>
    );
  }
  const colour = BADGE_COLOURS[classification] ?? NAVY;
  return (
    <span
      className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-body-sm-strong text-white", className)}
      style={{ backgroundColor: colour }}
    >
      <svg viewBox="0 0 10 10" className="size-2.5" aria-hidden>
        <polygon points="5,0 10,5 5,10 0,5" fill="white" opacity="0.85" />
      </svg>
      {CLASSIFICATION_NAMES[classification] ?? classification}
    </span>
  );
}

/** Big circular score out of 100. */
export function ScoreRing({
  score,
  classification,
  size = 168,
  label = "out of 100",
}: {
  score: number | null;
  classification: string | null;
  size?: number;
  label?: string;
}) {
  const r = 42;
  const c = 2 * Math.PI * r;
  const pct = score === null ? 0 : Math.max(0, Math.min(100, score)) / 100;
  const colour = classification ? (BADGE_COLOURS[classification] ?? LIME) : GRID;
  return (
    <svg
      viewBox="0 0 100 100"
      width={size}
      height={size}
      role="img"
      aria-label={score === null ? "Not evaluated" : `Score ${fmtScore(score)} out of 100`}
    >
      <circle cx="50" cy="50" r={r} fill="none" stroke={GRID} strokeWidth="8" />
      <circle
        cx="50"
        cy="50"
        r={r}
        fill="none"
        stroke={colour}
        strokeWidth="8"
        strokeLinecap="round"
        strokeDasharray={`${c * pct} ${c}`}
        transform="rotate(-90 50 50)"
      />
      <text x="50" y="50" textAnchor="middle" fontSize="20" fontWeight="700" fill={NAVY}>
        {score === null ? "–" : fmtScore(score)}
      </text>
      <text x="50" y="64" textAnchor="middle" fontSize="7" fill="#5B6B78">
        {label}
      </text>
    </svg>
  );
}

/** Radar chart of pillar percentages (0-100). Optional comparison series (e.g. national average). */
export function RadarChart({
  axes,
  values,
  compare,
  compareLabel = "National average",
  size = 280,
}: {
  axes: string[];
  values: (number | null)[];
  compare?: (number | null)[];
  compareLabel?: string;
  size?: number;
}) {
  const n = axes.length;
  const cx = 150;
  const cy = 140;
  const R = 95;
  const point = (i: number, v: number) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    return [cx + Math.cos(a) * R * (v / 100), cy + Math.sin(a) * R * (v / 100)];
  };
  const poly = (vals: (number | null)[]) => vals.map((v, i) => point(i, v ?? 0).join(",")).join(" ");
  return (
    <figure>
      <svg viewBox="-80 0 460 290" width="100%" style={{ maxWidth: size * 1.5 }} role="img" aria-label="Pillar performance radar chart">
        {[25, 50, 75, 100].map((g) => (
          <polygon key={g} points={poly(axes.map(() => g))} fill="none" stroke={GRID} strokeWidth="1" />
        ))}
        {axes.map((_, i) => {
          const [x, y] = point(i, 100);
          return <line key={i} x1={cx} y1={cy} x2={x} y2={y} stroke={GRID} />;
        })}
        {compare ? <polygon points={poly(compare)} fill="none" stroke={NAVY} strokeDasharray="4 3" strokeWidth="1.5" /> : null}
        <polygon points={poly(values)} fill={LIME} fillOpacity="0.35" stroke={LIME} strokeWidth="2" />
        {axes.map((a, i) => {
          const [x, y] = point(i, 122);
          return (
            <text key={a} x={x} y={y} textAnchor={Math.abs(x - cx) < 10 ? "middle" : x > cx ? "start" : "end"} fontSize="9" fill={NAVY}>
              {a.length > 24 ? `${a.slice(0, 22)}…` : a}
            </text>
          );
        })}
      </svg>
      <figcaption className="sr-only">
        {axes.map((a, i) => `${a}: ${values[i] ?? "–"}%`).join("; ")}
      </figcaption>
      {compare ? (
        <p className="mt-1 flex items-center justify-center gap-4 text-body-sm text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block size-2.5 rounded-sm" style={{ background: LIME }} /> This project
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0 w-4 border-t-2 border-dashed" style={{ borderColor: NAVY }} /> {compareLabel}
          </span>
        </p>
      ) : null}
    </figure>
  );
}

/** Horizontal bars: label, bar, value. */
export function BarList({
  rows,
  max,
  unit = "",
  colour = LIME,
  empty = "No data yet",
}: {
  rows: { label: string; value: number | null; hint?: string; colour?: string }[];
  max?: number;
  unit?: string;
  colour?: string;
  empty?: string;
}) {
  if (!rows.length) return <p className="py-6 text-center text-body-sm text-muted-foreground">{empty}</p>;
  const top = max ?? Math.max(1, ...rows.map((r) => r.value ?? 0));
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-3">
          <span className="truncate text-body-sm text-contrast" title={r.label}>
            {r.label}
          </span>
          <span className="h-2.5 overflow-hidden rounded-full bg-muted">
            <span
              className="block h-full rounded-full"
              style={{ width: `${Math.max(0, Math.min(100, ((r.value ?? 0) / top) * 100))}%`, background: r.colour ?? colour }}
            />
          </span>
          <span className="text-body-sm-strong text-contrast tabular-nums">
            {r.value === null ? "–" : `${fmtScore(r.value)}${unit}`}
            {r.hint ? <span className="ml-1 font-normal text-muted-foreground">{r.hint}</span> : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Vertical columns (histogram, distribution). */
export function Columns({
  rows,
  height = 160,
}: {
  rows: { label: string; value: number; colour?: string }[];
  height?: number;
}) {
  const top = Math.max(1, ...rows.map((r) => r.value));
  const w = 100 / Math.max(1, rows.length);
  return (
    <figure>
      <svg viewBox={`0 0 100 ${height / 2 + 14}`} width="100%" height={height} preserveAspectRatio="none" role="img" aria-label="Column chart">
        {rows.map((r, i) => {
          const h = (r.value / top) * (height / 2);
          return (
            <g key={r.label}>
              <rect x={i * w + w * 0.15} y={height / 2 - h} width={w * 0.7} height={h} fill={r.colour ?? LIME} rx="0.8" />
            </g>
          );
        })}
      </svg>
      <div className="grid text-center text-body-xs text-muted-foreground" style={{ gridTemplateColumns: `repeat(${rows.length}, minmax(0, 1fr))` }}>
        {rows.map((r) => (
          <span key={r.label} className="truncate" title={`${r.label}: ${r.value}`}>
            <span className="block text-body-sm-strong text-contrast">{r.value}</span>
            {r.label}
          </span>
        ))}
      </div>
    </figure>
  );
}

/** Line chart of values over ordered labels (e.g. months). */
export function TrendLine({
  points,
  min = 0,
  max = 100,
  height = 160,
}: {
  points: { label: string; value: number | null }[];
  min?: number;
  max?: number;
  height?: number;
}) {
  const pts = points.filter((p) => p.value !== null) as { label: string; value: number }[];
  if (!pts.length) return <p className="py-6 text-center text-body-sm text-muted-foreground">No results yet</p>;
  const W = 300;
  const H = 120;
  const x = (i: number) => (pts.length === 1 ? W / 2 : 16 + (i * (W - 32)) / (pts.length - 1));
  const y = (v: number) => H - 12 - ((v - min) / Math.max(1, max - min)) * (H - 24);
  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={height} role="img" aria-label="Trend line">
        {[0, 0.5, 1].map((g) => (
          <line key={g} x1="0" x2={W} y1={y(min + g * (max - min))} y2={y(min + g * (max - min))} stroke={GRID} />
        ))}
        <polyline points={pts.map((p, i) => `${x(i)},${y(p.value)}`).join(" ")} fill="none" stroke={LIME} strokeWidth="2.5" />
        {pts.map((p, i) => (
          <circle key={`${p.label}-${i}`} cx={x(i)} cy={y(p.value)} r="3.5" fill={NAVY}>
            <title>{`${p.label}: ${fmtScore(p.value)}`}</title>
          </circle>
        ))}
      </svg>
      <div className="flex justify-between text-body-xs text-muted-foreground">
        <span>{pts[0].label}</span>
        {pts.length > 1 ? <span>{pts[pts.length - 1].label}</span> : null}
      </div>
    </figure>
  );
}

/** Pillar bars with "earned / max" and percent. */
export function PillarBars({
  pillars,
}: {
  pillars: { key: string; name: string; maxMarks: number; earned: string | number; percent: number | null }[];
}) {
  return (
    <ul className="space-y-3">
      {pillars.map((p) => (
        <li key={p.key}>
          <div className="flex items-baseline justify-between gap-3 text-body-sm">
            <span className="text-body-sm-strong text-contrast">
              {p.key}. {p.name}
            </span>
            <span className="tabular-nums text-muted-foreground">
              {fmtScore(Number(p.earned))} / {p.maxMarks}
              {p.percent !== null ? ` · ${fmtScore(p.percent)}%` : ""}
            </span>
          </div>
          <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, (Number(p.earned) / p.maxMarks) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function StatCard({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  tone?: "warning" | "danger";
}) {
  return (
    <div
      className={cn(
        "rounded-md border bg-card p-4",
        tone === "warning" && "border-warning/50",
        tone === "danger" && "border-destructive/50",
      )}
    >
      <p className="text-body-sm text-muted-foreground">{label}</p>
      <p className="mt-1 text-heading-md text-contrast tabular-nums">{value}</p>
      {hint ? <p className="mt-0.5 text-body-sm text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export function Panel({
  title,
  actions,
  children,
  className,
}: {
  title?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("rounded-md border bg-card p-5", className)}>
      {title || actions ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          {title ? <h2 className="text-heading-sm text-contrast">{title}</h2> : <span />}
          {actions}
        </div>
      ) : null}
      {children}
    </section>
  );
}
