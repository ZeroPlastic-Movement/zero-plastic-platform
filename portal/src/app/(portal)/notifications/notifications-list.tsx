"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { BellIcon } from "lucide-react";
import { toast } from "sonner";
import { FormError } from "@/components/form-error";
import { PageHeader } from "@/components/page-header";
import { NotificationRow, splitByDay } from "@/components/notification-row";
import { AlertSwitches } from "@/components/alert-switches";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { districtIds } from "@/lib/access";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { NOTIFICATIONS_CHANGED } from "@/lib/events";
import type {
  NotificationChannelSetting,
  NotificationItem,
  NotificationPage,
} from "@/lib/types";

type Filter = "all" | "action";

export function NotificationsList() {
  const router = useRouter();
  const { user } = useAuth();
  const [filter, setFilter] = useState<Filter>("all");
  const [page, setPage] = useState<NotificationPage | null>(null);
  const [more, setMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api<NotificationPage>(`/portal/notifications?filter=${filter}`)
      .then((p) => {
        setPage(p);
        setError(null);
      })
      .catch((err) => setError(errorMessage(err)));
  }, [filter]);

  useEffect(() => {
    load();
    window.addEventListener(NOTIFICATIONS_CHANGED, load);
    return () => window.removeEventListener(NOTIFICATIONS_CHANGED, load);
  }, [load]);

  async function loadMore() {
    if (!page?.nextBefore) return;
    setMore(true);
    try {
      const next = await api<NotificationPage>(
        `/portal/notifications?filter=${filter}&before=${encodeURIComponent(page.nextBefore)}`,
      );
      setPage({ ...next, items: [...page.items, ...next.items] });
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setMore(false);
    }
  }

  async function open(n: NotificationItem) {
    if (!n.read) {
      await api(`/portal/notifications/${n.id}/read`, { method: "POST" }).catch(
        () => undefined,
      );
      window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));
    }
    if (n.link?.startsWith("/")) router.push(n.link);
  }

  async function markAll() {
    try {
      await api("/portal/notifications/read-all", { method: "POST" });
      window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  const { today, earlier } = splitByDay(page?.items ?? []);
  const districts = user ? districtIds(user) : [];

  return (
    <div className="mx-auto max-w-[1100px] space-y-6">
      <PageHeader
        title="Notifications"
        description="Alerts about your chapter's Volunteers, projects, reports and gems."
        actions={
          page && page.unread > 0 ? (
            <Button variant="outline" onClick={() => void markAll()}>
              Mark all read
            </Button>
          ) : null
        }
      />
      <FormError message={error} />

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-4">
          <Tabs value={filter} onValueChange={(v) => setFilter(v as Filter)}>
            <TabsList>
              <TabsTrigger value="all">All</TabsTrigger>
              <TabsTrigger value="action">
                Needs action
                {page && page.needsAction > 0 ? ` (${page.needsAction})` : ""}
              </TabsTrigger>
            </TabsList>
          </Tabs>

          <div className="overflow-hidden rounded-md border bg-card">
            {!page ? (
              <div className="space-y-3 p-5">
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
              </div>
            ) : page.items.length === 0 ? (
              <div className="px-6 py-16 text-center">
                <BellIcon className="mx-auto mb-3 size-8 text-icon-subtle" />
                <p className="text-heading-sm text-contrast">
                  {filter === "action"
                    ? "Nothing needs your action"
                    : "No notifications yet"}
                </p>
                <p className="mx-auto mt-1 max-w-[420px] text-body-md text-muted-foreground">
                  New projects to review, reports, gem claims and Volunteers
                  waiting show here.
                </p>
              </div>
            ) : (
              <>
                {today.length ? (
                  <Group label="Today" items={today} onOpen={open} />
                ) : null}
                {earlier.length ? (
                  <Group label="Earlier" items={earlier} onOpen={open} />
                ) : null}
              </>
            )}
          </div>
          {page?.nextBefore ? (
            <div className="text-center">
              <Button
                variant="outline"
                disabled={more}
                onClick={() => void loadMore()}
              >
                {more ? "Loading…" : "Show older"}
              </Button>
            </div>
          ) : null}
        </div>

        <aside className="space-y-6">
          <ChannelCard />
          {districts.map((id) => (
            <div key={id} className="rounded-md border bg-card p-5">
              <p className="text-heading-sm text-contrast">District alerts</p>
              <p className="mt-1 mb-4 text-body-sm text-muted-foreground">
                For everyone on the district team.
              </p>
              <AlertSwitches path={`/portal/districts/${id}/alerts`} compact />
            </div>
          ))}
        </aside>
      </div>
    </div>
  );
}

function Group({
  label,
  items,
  onOpen,
}: {
  label: string;
  items: NotificationItem[];
  onOpen: (n: NotificationItem) => void;
}) {
  return (
    <section>
      <p className="border-b bg-muted/50 px-5 py-2 text-label-section text-muted-foreground">
        {label}
      </p>
      <ul className="divide-y">
        {items.map((n) => (
          <li key={n.id}>
            <NotificationRow item={n} onOpen={() => onOpen(n)} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Personal choice: alerts in the portal only, or also by email. */
function ChannelCard() {
  const [setting, setSetting] = useState<NotificationChannelSetting | null>(
    null,
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api<NotificationChannelSetting>("/portal/me/notification-channel")
      .then(setSetting)
      .catch(() => undefined);
  }, []);

  async function change(channel: string) {
    setSaving(true);
    try {
      setSetting(
        await api<NotificationChannelSetting>(
          "/portal/me/notification-channel",
          { method: "PUT", body: { channel } },
        ),
      );
      toast.success("Saved");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-md border bg-card p-5">
      <p className="text-heading-sm text-contrast">How you get alerts</p>
      <p className="mt-1 mb-4 text-body-sm text-muted-foreground">
        Just for you. Everything always shows here and in the bell.
      </p>
      {setting ? (
        <RadioGroup
          value={setting.channel}
          onValueChange={(v) => void change(v)}
          disabled={saving}
          className="space-y-3"
        >
          <div className="flex items-start gap-3">
            <RadioGroupItem value="IN_APP" id="ch-app" className="mt-0.5" />
            <Label htmlFor="ch-app" className="block font-normal">
              <span className="block text-body-md-strong">
                In the portal only
              </span>
            </Label>
          </div>
          <div className="flex items-start gap-3">
            <RadioGroupItem value="EMAIL" id="ch-email" className="mt-0.5" />
            <Label htmlFor="ch-email" className="block font-normal">
              <span className="block text-body-md-strong">Email me too</span>
              <span className="block text-body-sm text-muted-foreground">
                To {setting.email}
              </span>
            </Label>
          </div>
        </RadioGroup>
      ) : (
        <Skeleton className="h-16 w-full" />
      )}
    </div>
  );
}
