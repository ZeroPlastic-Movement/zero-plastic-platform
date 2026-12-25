import type { PortalProject } from "@/lib/types";

/** Projects created from 25 Dec 2026: 1 mark a minute, plus contribution marks for the committee. */
export function usesMinuteMarks(p: Pick<PortalProject, "markingPolicy">) {
  return (p.markingPolicy ?? 1) >= 2;
}

export const STAR_WORDS = [
  "",
  "Weak",
  "Fair",
  "Good",
  "Very good",
  "Excellent",
] as const;

export function fmtMarks(n: number) {
  return n.toLocaleString("en-GB", { maximumFractionDigits: 2 });
}

export function signedMarks(n: number) {
  return `${n < 0 ? "−" : "+"}${fmtMarks(Math.abs(n))}`;
}
