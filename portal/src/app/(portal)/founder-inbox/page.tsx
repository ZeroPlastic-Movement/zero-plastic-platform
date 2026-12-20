"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { LockIcon, PaperclipIcon } from "lucide-react";
import { toast } from "sonner";
import { FormError } from "@/components/form-error";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";

// Complaints and suggestions Volunteers send straight to the founder. Super admin only.

type Status = "NEW" | "READ" | "CLOSED";
type Filter = Status | "ALL";

interface FounderMessage {
  id: string;
  kind: "COMPLAINT" | "SUGGESTION";
  subject: string;
  body: string;
  attachments: Array<{ index: number; name: string }>;
  status: Status;
  founderNote: string | null;
  createdAt: string;
  closedAt: string | null;
  volunteer: {
    id: string;
    name: string | null;
    email: string | null;
    phone: string | null;
    chapter: { id: string; name: string; district: string } | null;
  };
}

function when(iso: string): string {
  return new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function KindBadge({ kind }: { kind: FounderMessage["kind"] }) {
  return (
    <Badge variant={kind === "COMPLAINT" ? "destructive" : "secondary"}>
      {kind === "COMPLAINT" ? "Complaint" : "Suggestion"}
    </Badge>
  );
}

export default function FounderInboxPage() {
  const { user } = useAuth();
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>("ALL");
  const [items, setItems] = useState<FounderMessage[] | null>(null);
  const [newCount, setNewCount] = useState(0);
  const [selected, setSelected] = useState<FounderMessage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (user && !user.isSuperAdmin) router.replace("/dashboard/");
  }, [user, router]);

  useEffect(() => {
    if (!user?.isSuperAdmin) return;
    let stale = false;
    api<{ items: FounderMessage[]; newCount: number }>(
      `/portal/admin/founder-inbox${filter === "ALL" ? "" : `?status=${filter}`}`,
    )
      .then((r) => {
        if (stale) return;
        setItems(r.items);
        setNewCount(r.newCount);
        setError(null);
      })
      .catch((err) => !stale && setError(errorMessage(err)));
    return () => {
      stale = true;
    };
  }, [user, filter, tick]);

  // A notification links here with ?id=… to open that message.
  useEffect(() => {
    if (!user?.isSuperAdmin) return;
    const id = new URLSearchParams(window.location.search).get("id");
    if (id) void openMessage(id);
  }, [user]);

  async function openMessage(id: string) {
    try {
      const m = await api<FounderMessage>(`/portal/admin/founder-inbox/${id}`);
      setSelected(m);
      setTick((t) => t + 1);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  if (!user?.isSuperAdmin) return null;

  return (
    <div className="mx-auto max-w-[1200px] space-y-6">
      <PageHeader
        title="Founder inbox"
        description={
          <span className="inline-flex items-center gap-2">
            <LockIcon className="size-4" />
            Complaints and suggestions from Volunteers. Only you can see these;
            no chapter leader, Coordinator or District Director can.
          </span>
        }
      />

      <Tabs
        value={filter}
        onValueChange={(v) => {
          setFilter(v as Filter);
          setItems(null);
        }}
      >
        <TabsList>
          <TabsTrigger value="ALL">All</TabsTrigger>
          <TabsTrigger value="NEW">
            New{newCount ? ` (${newCount})` : ""}
          </TabsTrigger>
          <TabsTrigger value="READ">Read</TabsTrigger>
          <TabsTrigger value="CLOSED">Closed</TabsTrigger>
        </TabsList>
      </Tabs>

      <FormError message={error} />

      <div className="grid gap-6 lg:grid-cols-[380px_1fr]">
        <div className="overflow-hidden rounded-md border bg-card">
          {items === null ? (
            <div className="space-y-3 p-4">
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
            </div>
          ) : items.length === 0 ? (
            <p className="p-8 text-center text-body-md text-muted-foreground">
              Nothing here yet
            </p>
          ) : (
            <ul className="divide-y">
              {items.map((m) => (
                <li key={m.id}>
                  <button
                    type="button"
                    onClick={() => void openMessage(m.id)}
                    className={cn(
                      "w-full space-y-1 px-4 py-3 text-left hover:bg-accent",
                      selected?.id === m.id && "bg-accent",
                    )}
                  >
                    <div className="flex items-center gap-2">
                      {m.status === "NEW" ? (
                        <span
                          className="size-2 rounded-full bg-primary"
                          aria-label="New"
                        />
                      ) : null}
                      <span
                        className={cn(
                          "flex-1 truncate text-body-md",
                          m.status === "NEW" && "text-body-md-strong",
                        )}
                      >
                        {m.subject}
                      </span>
                      <KindBadge kind={m.kind} />
                    </div>
                    <div className="text-body-sm text-muted-foreground">
                      {m.volunteer.name ?? m.volunteer.email ?? "Volunteer"} ·{" "}
                      {when(m.createdAt)}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {selected ? (
          <MessageDetails
            key={selected.id}
            message={selected}
            onSaved={(m) => {
              setSelected(m);
              setTick((t) => t + 1);
            }}
          />
        ) : (
          <div className="hidden items-center justify-center rounded-md border border-dashed p-10 text-body-md text-muted-foreground lg:flex">
            Pick a message to read it
          </div>
        )}
      </div>
    </div>
  );
}

function MessageDetails({
  message: m,
  onSaved,
}: {
  message: FounderMessage;
  onSaved: (m: FounderMessage) => void;
}) {
  const [note, setNote] = useState(m.founderNote ?? "");
  const [saving, setSaving] = useState(false);

  async function save(body: {
    status?: "READ" | "CLOSED";
    founderNote?: string;
  }) {
    setSaving(true);
    try {
      onSaved(
        await api<FounderMessage>(`/portal/admin/founder-inbox/${m.id}`, {
          method: "PATCH",
          body,
        }),
      );
      toast.success(
        body.status === "CLOSED"
          ? "Marked as closed"
          : body.status === "READ"
            ? "Opened again"
            : "Note saved",
      );
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function download(index: number) {
    try {
      const { url } = await api<{ url: string }>(
        `/portal/admin/founder-inbox/${m.id}/attachments/${index}`,
      );
      window.open(url, "_blank", "noopener");
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  const v = m.volunteer;
  return (
    <article className="space-y-6 rounded-md border bg-card p-6">
      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <KindBadge kind={m.kind} />
          <Badge variant="outline">
            {m.status === "CLOSED"
              ? "Closed"
              : m.status === "NEW"
                ? "New"
                : "Read"}
          </Badge>
        </div>
        <h2 className="text-heading-md text-contrast">{m.subject}</h2>
        <p className="text-body-sm text-muted-foreground">
          Sent {when(m.createdAt)}
        </p>
      </header>

      <dl className="grid gap-4 rounded-md bg-muted/40 p-4 sm:grid-cols-2">
        <div>
          <dt className="text-body-sm text-muted-foreground">Volunteer</dt>
          <dd className="text-body-md text-contrast">
            {v.name ?? "No name yet"}
          </dd>
        </div>
        <div>
          <dt className="text-body-sm text-muted-foreground">Chapter</dt>
          <dd className="text-body-md text-contrast">
            {v.chapter
              ? `${v.chapter.name} (${v.chapter.district})`
              : "No chapter"}
          </dd>
        </div>
        <div>
          <dt className="text-body-sm text-muted-foreground">Email</dt>
          <dd className="text-body-md break-words text-contrast">
            {v.email ?? "—"}
          </dd>
        </div>
        <div>
          <dt className="text-body-sm text-muted-foreground">Phone</dt>
          <dd className="text-body-md text-contrast">{v.phone ?? "—"}</dd>
        </div>
      </dl>

      <p className="text-body-md whitespace-pre-wrap text-contrast">{m.body}</p>

      {m.attachments.length ? (
        <div className="space-y-2">
          <Label>Attachments</Label>
          <div className="flex flex-wrap gap-2">
            {m.attachments.map((a) => (
              <Button
                key={a.index}
                variant="outline"
                size="sm"
                onClick={() => void download(a.index)}
              >
                <PaperclipIcon />
                {a.name}
              </Button>
            ))}
          </div>
        </div>
      ) : null}

      <div className="space-y-2">
        <Label htmlFor="founder-note">Your private note</Label>
        <Textarea
          id="founder-note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Only you see this. The Volunteer never does."
        />
      </div>

      <div className="flex flex-wrap justify-end gap-2">
        <Button
          variant="outline"
          disabled={saving || note === (m.founderNote ?? "")}
          onClick={() => void save({ founderNote: note })}
        >
          Save note
        </Button>
        {m.status === "CLOSED" ? (
          <Button
            variant="outline"
            disabled={saving}
            onClick={() => void save({ status: "READ" })}
          >
            Open again
          </Button>
        ) : (
          <Button
            disabled={saving}
            onClick={() => void save({ status: "CLOSED", founderNote: note })}
          >
            Mark as closed
          </Button>
        )}
      </div>
    </article>
  );
}
