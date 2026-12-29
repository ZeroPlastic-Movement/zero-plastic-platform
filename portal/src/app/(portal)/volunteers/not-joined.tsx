"use client";

import { useEffect, useState } from "react";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  HistoryIcon,
  SearchIcon,
} from "lucide-react";
import { FormError } from "@/components/form-error";
import { OldRecordDialog, fmt } from "@/components/old-app";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDate } from "@/components/volunteer-badges";
import { ApiError, api, errorMessage } from "@/lib/api";
import type { OldAppRecord } from "@/lib/types";

interface Page {
  total: number;
  page: number;
  pageSize: number;
  items: OldAppRecord[];
}

/** Volunteers of the previous app who haven't signed in to this one, most marks first. */
export function NotJoined() {
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [projects, setProjects] = useState("with");
  const [page, setPage] = useState(1);
  const [list, setList] = useState<Page | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [closed, setClosed] = useState(false);
  const [viewing, setViewing] = useState<number | null>(null);

  useEffect(() => {
    const next = query.trim();
    if (next === debounced) return;
    const t = setTimeout(() => {
      setDebounced(next);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [query, debounced]);

  useEffect(() => {
    let stale = false;
    const qs = new URLSearchParams({ projects, page: String(page) });
    if (debounced) qs.set("q", debounced);
    api<Page>(`/portal/old-app/not-joined?${qs}`)
      .then((r) => {
        if (stale) return;
        setList(r);
        setError(null);
      })
      .catch((err) => {
        if (stale) return;
        if (err instanceof ApiError && err.status === 403) setClosed(true);
        else setError(errorMessage(err));
      });
    return () => {
      stale = true;
    };
  }, [debounced, projects, page]);

  const filtersOn = !!debounced || projects !== "with";
  if (closed || (list && !list.total && !filtersOn)) {
    return (
      <div className="rounded-md border bg-card px-6 py-16 text-center">
        <HistoryIcon className="mx-auto mb-3 size-8 text-icon-subtle" />
        <p className="text-heading-sm text-contrast">Nobody here yet</p>
        <p className="mt-1 text-body-md text-muted-foreground">
          Volunteers from the old app show here once the national team has added
          the old records.
        </p>
      </div>
    );
  }

  const pages = list ? Math.max(1, Math.ceil(list.total / list.pageSize)) : 1;
  return (
    <>
      <FormError message={error} />
      <div className="flex flex-wrap gap-3">
        <div className="relative min-w-[240px] flex-1">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-icon-subtle" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name, number, email or phone"
            style={{ paddingLeft: 48 }}
            aria-label="Search Volunteers who haven't joined"
          />
        </div>
        <div className="w-[230px]">
          <Select
            value={projects}
            onValueChange={(v) => {
              setProjects(v);
              setPage(1);
            }}
          >
            <SelectTrigger aria-label="Projects">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="with">Took part in projects</SelectItem>
              <SelectItem value="any">Everyone who signed up</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="overflow-hidden rounded-md border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-6">Volunteer</TableHead>
              <TableHead>University or organisation</TableHead>
              <TableHead>Phone</TableHead>
              <TableHead>Volunteer since</TableHead>
              <TableHead>Marks</TableHead>
              <TableHead className="pr-6">Projects</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {!list && !error
              ? Array.from({ length: 6 }).map((_, i) => (
                  <TableRow key={i}>
                    <TableCell colSpan={6} className="px-6 py-4">
                      <Skeleton className="h-8 w-full" />
                    </TableCell>
                  </TableRow>
                ))
              : null}
            {list && !list.items.length ? (
              <TableRow>
                <TableCell colSpan={6} className="py-16 text-center">
                  <p className="text-heading-sm text-contrast">No matches</p>
                </TableCell>
              </TableRow>
            ) : null}
            {list?.items.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="py-3 pl-6">
                  <button
                    type="button"
                    onClick={() => setViewing(r.id)}
                    className="block max-w-[240px] truncate text-left text-body-md-strong text-contrast hover:underline"
                  >
                    {r.name || "No name"}
                  </button>
                  <p className="max-w-[240px] truncate text-body-sm text-muted-foreground">
                    {r.email ?? ""}
                  </p>
                  {r.volunteerNumber ? (
                    <p className="text-body-sm text-muted-foreground">
                      {r.volunteerNumber}
                    </p>
                  ) : null}
                </TableCell>
                <TableCell className="max-w-[240px] text-body-md whitespace-normal">
                  {r.organisation ?? "—"}
                  {r.district ? (
                    <span className="block text-body-sm text-muted-foreground">
                      {r.district}
                    </span>
                  ) : null}
                </TableCell>
                <TableCell className="text-body-md">
                  {r.mobile ?? "—"}
                </TableCell>
                <TableCell className="text-body-md">
                  {formatDate(r.since)}
                </TableCell>
                <TableCell className="text-body-md text-contrast">
                  {fmt(r.points)}
                </TableCell>
                <TableCell className="pr-6 text-body-md">
                  {fmt(r.projects)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {list && list.total ? (
        <div className="flex items-center justify-between text-body-sm">
          <span>
            Showing {fmt((list.page - 1) * list.pageSize + 1)}–
            {fmt(Math.min(list.page * list.pageSize, list.total))} of{" "}
            {fmt(list.total)}
          </span>
          {pages > 1 ? (
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                <ChevronLeftIcon />
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= pages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
                <ChevronRightIcon />
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
      <OldRecordDialog
        oldId={viewing}
        onOpenChange={(o) => !o && setViewing(null)}
      />
    </>
  );
}
