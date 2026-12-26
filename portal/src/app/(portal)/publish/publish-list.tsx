"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ChevronRightIcon,
  ImageIcon,
  SearchIcon,
  Share2Icon,
  TriangleAlertIcon,
} from "lucide-react";
import { FormError } from "@/components/form-error";
import { PageHeader } from "@/components/page-header";
import {
  BRAND_NAME,
  CHANNEL_NAME,
  PostBadge,
  PostLink,
} from "@/components/publish-badges";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { canPublish } from "@/lib/access";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useClubSide } from "@/lib/club-side";
import type { PublishListItem, PublishListPage, PublishTab } from "@/lib/types";

const PAGE_SIZE = 25;
const TABS: Array<{ key: PublishTab; label: string; empty: string }> = [
  {
    key: "READY",
    label: "To publish",
    empty: "Projects appear here once their report is approved.",
  },
  {
    key: "PUBLISHED",
    label: "Published",
    empty: "Projects move here once they are posted.",
  },
  {
    key: "NOT_PUBLISHING",
    label: "Not publishing",
    empty: "Projects you decide not to publish are kept here.",
  },
];

function day(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function TextBadge({ item }: { item: PublishListItem }) {
  if (item.textStatus === "WRITING")
    return <Badge data-tone="outlined">Writing the text…</Badge>;
  if (item.textStatus === "READY")
    return <Badge data-tone="accent">Text ready to check</Badge>;
  if (item.textStatus === "FAILED")
    return <Badge data-tone="amber">Text not written</Badge>;
  return <Badge data-tone="dotted">No text yet</Badge>;
}

/** Finished projects with an approved report, ready to go on social media and the websites. */
export function PublishList() {
  const { user } = useAuth();
  const { addTo } = useClubSide();
  const router = useRouter();
  const allowed = user ? canPublish(user) : false;

  const [tab, setTab] = useState<PublishTab>("READY");
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [page, setPage] = useState(1);
  const [list, setList] = useState<PublishListPage | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (user && !allowed) router.replace("/dashboard/");
  }, [user, allowed, router]);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebounced(query.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    if (!allowed) return;
    const qs = addTo(
      new URLSearchParams({
        tab,
        page: String(page),
        pageSize: String(PAGE_SIZE),
      }),
    );
    if (debounced) qs.set("q", debounced);
    let stale = false;
    api<PublishListPage>(`/portal/publishing?${qs}`)
      .then((res) => {
        if (stale) return;
        setList(res);
        setError(null);
      })
      .catch((err) => {
        if (!stale) setError(errorMessage(err));
      });
    return () => {
      stale = true;
    };
  }, [allowed, tab, page, debounced, addTo]);

  if (!allowed) return null;
  const pages = list ? Math.max(1, Math.ceil(list.total / PAGE_SIZE)) : 1;
  const current = TABS.find((t) => t.key === tab)!;

  return (
    <div className="mx-auto max-w-[1100px] space-y-6">
      <PageHeader
        title="Publish"
        description="Finished projects with an approved report. Check the text and photos, then post them to social media and the website."
      />

      {list && !list.connected ? (
        <div
          className="flex gap-3 rounded-md bg-warning-light p-4 text-warning"
          role="status"
        >
          <TriangleAlertIcon className="size-5 shrink-0" />
          <p className="text-body-md">
            The portal isn&apos;t connected to Make yet. You can prepare
            projects, but you can&apos;t post them.
          </p>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <Tabs
          value={tab}
          onValueChange={(v) => {
            setTab(v as PublishTab);
            setPage(1);
            setList((l) => l && { ...l, items: [], total: -1 });
          }}
        >
          <TabsList>
            {TABS.map((t) => (
              <TabsTrigger key={t.key} value={t.key}>
                {t.label}
                {list ? ` (${list.counts[t.key]})` : ""}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <div className="relative min-w-[240px] flex-1">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-icon-subtle" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search projects"
            aria-label="Search projects"
            style={{ paddingLeft: 48 }}
          />
        </div>
      </div>

      <FormError message={error} />

      <div className="overflow-hidden rounded-md border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-6">Project</TableHead>
              <TableHead>Report approved</TableHead>
              <TableHead>{tab === "PUBLISHED" ? "Posts" : "Status"}</TableHead>
              <TableHead className="pr-6 text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(list === null || list.total < 0) && !error
              ? Array.from({ length: 4 }).map((_, i) => (
                  <TableRow key={i}>
                    <TableCell colSpan={4} className="px-6 py-4">
                      <Skeleton className="h-12 w-full" />
                    </TableCell>
                  </TableRow>
                ))
              : null}
            {list?.total === 0 ? (
              <TableRow>
                <TableCell colSpan={4} className="py-14 text-center">
                  <Share2Icon className="mx-auto size-10 text-icon-subtle" />
                  <p className="mt-3 text-heading-sm text-contrast">
                    {debounced ? "No projects found" : "Nothing here yet"}
                  </p>
                  {debounced ? (
                    <Button
                      variant="link"
                      className="mt-2"
                      onClick={() => setQuery("")}
                    >
                      Clear search
                    </Button>
                  ) : (
                    <p className="mt-1 text-body-md text-muted-foreground">
                      {current.empty}
                    </p>
                  )}
                </TableCell>
              </TableRow>
            ) : null}
            {list?.items.map((p) => {
              const href = `/publish/project/?id=${p.projectId}`;
              return (
                <TableRow key={p.projectId}>
                  <TableCell className="max-w-[420px] py-3 pl-6">
                    <div className="flex items-center gap-4">
                      {p.photoUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={p.photoUrl}
                          alt=""
                          loading="lazy"
                          className="size-14 shrink-0 rounded-sm object-cover"
                        />
                      ) : (
                        <span className="flex size-14 shrink-0 items-center justify-center rounded-sm bg-muted">
                          <ImageIcon className="size-5 text-icon-subtle" />
                        </span>
                      )}
                      <div className="min-w-0">
                        <Link
                          href={href}
                          className="block truncate text-body-md-strong text-contrast hover:underline"
                        >
                          {p.title ?? "Untitled project"}
                        </Link>
                        <p className="truncate text-body-sm text-muted-foreground">
                          {p.organiser} · {day(p.startAt)}
                        </p>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="text-body-md">
                    {day(p.approvedAt)}
                  </TableCell>
                  <TableCell>
                    {p.posts.length ? (
                      <ul className="space-y-1">
                        {p.posts.map((post) => (
                          <li key={post.id} className="flex items-center gap-2">
                            {post.status === "POSTED" && post.link ? (
                              <PostLink post={post}>
                                {CHANNEL_NAME[post.channel]}
                              </PostLink>
                            ) : (
                              <>
                                <span className="text-body-sm">
                                  {CHANNEL_NAME[post.channel]}
                                </span>
                                <PostBadge status={post.status} />
                              </>
                            )}
                            <span className="text-body-sm text-muted-foreground">
                              {BRAND_NAME[post.brand]}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <TextBadge item={p} />
                    )}
                  </TableCell>
                  <TableCell className="pr-6 text-right">
                    <Link
                      href={href}
                      className="inline-flex items-center gap-1 text-body-sm-strong text-link hover:underline"
                    >
                      {tab === "READY" ? "Check and publish" : "Open"}
                      <ChevronRightIcon className="size-4" />
                    </Link>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      {list && pages > 1 ? (
        <div className="flex items-center justify-between text-body-sm">
          <span>
            Showing {(page - 1) * PAGE_SIZE + 1}–
            {Math.min(page * PAGE_SIZE, list.total)} of {list.total}
          </span>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => setPage(page - 1)}
            >
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= pages}
              onClick={() => setPage(page + 1)}
            >
              Next
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
