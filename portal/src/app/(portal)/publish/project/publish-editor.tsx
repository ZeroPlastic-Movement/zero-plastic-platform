"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckIcon,
  ImagePlusIcon,
  Loader2Icon,
  RefreshCwIcon,
  SendIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Breadcrumb } from "@/components/breadcrumb";
import { FormError } from "@/components/form-error";
import { PageHeader } from "@/components/page-header";
import { formatDateTime } from "@/components/project-badges";
import {
  BRAND_NAME,
  CHANNEL_NAME,
  CHANNELS,
  PostBadge,
  PostLink,
} from "@/components/publish-badges";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { canPublish } from "@/lib/access";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type {
  PublishBrand,
  PublishChannel,
  PublishDetail,
  PublishDraft,
  PublishPost,
} from "@/lib/types";
import { uploadFile } from "@/lib/upload";

const MAX_PHOTOS = 10;
const POLL_MS = 4000;
/** The longest caption each network takes. */
const CAPTION_MAX: Partial<Record<PublishChannel, number>> = {
  LINKEDIN: 3000,
  INSTAGRAM: 2200,
};

const draftOf = (d: PublishDetail): PublishDraft => ({
  brand: d.brand,
  caption: d.caption,
  blogTitle: d.blogTitle,
  blogPost: d.blogPost,
  photoUrls: d.photoUrls,
});

const same = (a: PublishDraft, b: PublishDraft) =>
  JSON.stringify(a) === JSON.stringify(b);

/** Trailing spaces go when saving, so they don't count as a change. */
const trimmed = (d: PublishDraft): PublishDraft => ({
  ...d,
  caption: d.caption.trim(),
  blogTitle: d.blogTitle.trim(),
  blogPost: d.blogPost.trim(),
});

/** "Facebook, LinkedIn and Website" */
function listed(names: string[]): string {
  return names.length < 2
    ? names.join("")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-4 rounded-md border bg-card p-6">
      <div>
        <h2 className="text-heading-sm text-contrast">{title}</h2>
        {hint ? (
          <p className="mt-1 text-body-sm text-muted-foreground">{hint}</p>
        ) : null}
      </div>
      {children}
    </section>
  );
}

export function PublishEditor() {
  const { user } = useAuth();
  const router = useRouter();
  const id = useSearchParams().get("id") ?? "";
  const allowed = user ? canPublish(user) : false;

  const [data, setData] = useState<PublishDetail | null>(null);
  const [draft, setDraft] = useState<PublishDraft | null>(null);
  const [skipped, setSkipped] = useState<PublishChannel[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [added, setAdded] = useState<string[]>([]);
  const [asking, setAsking] = useState<"publish" | "write" | null>(null);
  const photoInput = useRef<HTMLInputElement>(null);

  /** Shows what the server has now, including the texts. */
  const show = useCallback((d: PublishDetail) => {
    setData(d);
    setDraft(draftOf(d));
    setError(null);
  }, []);

  useEffect(() => {
    if (user && !allowed) router.replace("/dashboard/");
  }, [user, allowed, router]);

  useEffect(() => {
    if (!allowed || !id) return;
    let stale = false;
    api<PublishDetail>(`/portal/publishing/${id}`)
      .then(async (d) => {
        if (stale) return;
        show(d);
        // Reports approved before the portal wrote texts by itself: nobody has to ask for them.
        const untouched =
          d.textStatus === null && !d.caption && !d.blogTitle && !d.blogPost;
        if (!untouched || !d.connected || d.notPublishing || d.project.demo)
          return;
        const started = await api<PublishDetail>(
          `/portal/publishing/${id}/write`,
          { method: "POST" },
        );
        if (!stale) show(started);
      })
      .catch((err) => {
        if (!stale) setError(errorMessage(err));
      });
    return () => {
      stale = true;
    };
  }, [allowed, id, show]);

  const writing = data?.textStatus === "WRITING";
  const posting = data?.posts.some((p) => p.status === "POSTING") ?? false;
  const dirty =
    !!data && !!draft && !same(trimmed(draft), trimmed(draftOf(data)));

  // Make works in the background: look again until it is done.
  useEffect(() => {
    if (!writing && !posting) return;
    let stale = false;
    const timer = window.setInterval(() => {
      api<PublishDetail>(`/portal/publishing/${id}`)
        .then((d) => {
          if (stale) return;
          // While only posts are on their way, what is being typed stays.
          if (writing) show(d);
          else setData(d);
        })
        .catch(() => undefined);
    }, POLL_MS);
    return () => {
      stale = true;
      window.clearInterval(timer);
    };
  }, [writing, posting, id, show]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  if (!allowed) return null;
  if (!id || (error && !data))
    return (
      <div className="mx-auto max-w-[1100px] space-y-6">
        <Breadcrumb parent="Publish" href="/publish/" />
        <FormError message={error ?? "Choose a project to publish first."} />
      </div>
    );
  if (!data || !draft)
    return (
      <div className="mx-auto max-w-[1100px] space-y-6">
        <Skeleton className="h-10 w-80" />
        <Skeleton className="h-64 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );

  const set = (patch: Partial<PublishDraft>) =>
    setDraft((d) => d && { ...d, ...patch });
  const locked = writing || busy;
  const choices = [...new Set([...data.photoChoices, ...added])];
  const unpicked = choices.filter((u) => !draft.photoUrls.includes(u));
  const hasText = Boolean(
    draft.caption.trim() || draft.blogTitle.trim() || draft.blogPost.trim(),
  );

  const postFor = (channel: PublishChannel): PublishPost | undefined =>
    data.posts.find((p) => p.brand === draft.brand && p.channel === channel);
  /** Why this one can't be ticked, or null. */
  const closed = (channel: PublishChannel): string | null => {
    const post = postFor(channel);
    if (post && post.status !== "FAILED") return "";
    if (!data.connected) return "The portal isn't connected to Make yet";
    if (!data.pages) return "Make didn't answer. Reload the page to try again";
    if (
      !data.pages.some((p) => p.brand === draft.brand && p.channel === channel)
    )
      return `${BRAND_NAME[draft.brand]} isn't connected in Make yet`;
    return null;
  };
  const chosen = CHANNELS.filter(
    (c) => closed(c) === null && !skipped.includes(c),
  );
  const social = chosen.some((c) => c !== "WEBSITE");
  const tooLong = chosen.filter(
    (c) => draft.caption.trim().length > (CAPTION_MAX[c] ?? Infinity),
  );
  const missing = data.project.demo
    ? "This is a demo project, so it can't be published."
    : writing
      ? "The text is being written. Check it before you publish."
      : chosen.length === 0
        ? CHANNELS.some((c) => closed(c) === null)
          ? "Tick at least one page."
          : "Nothing left to publish here for now."
        : draft.photoUrls.length === 0
          ? "Choose at least one photo."
          : social && !draft.caption.trim()
            ? "Write the caption first."
            : tooLong.length
              ? `The caption is too long for ${listed(tooLong.map((c) => CHANNEL_NAME[c]))}. Shorten it or untick ${tooLong.length > 1 ? "them" : "it"}.`
              : chosen.includes("WEBSITE") &&
                  (!draft.blogTitle.trim() || !draft.blogPost.trim())
                ? "Write the blog title and blog post first."
                : null;

  /** Runs one change and shows the result. False when it didn't work. */
  async function run(work: () => Promise<PublishDetail>): Promise<boolean> {
    setBusy(true);
    try {
      show(await work());
      return true;
    } catch (err) {
      toast.error(errorMessage(err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  const put = (body: PublishDraft) =>
    api<PublishDetail>(`/portal/publishing/${id}`, { method: "PUT", body });

  async function save() {
    if (await run(() => put(draft!))) toast.success("Saved");
  }

  async function write() {
    setAsking(null);
    await run(async () => {
      // The brand and photos stay as chosen; only the texts are written again.
      if (dirty) await put(draft!);
      return api<PublishDetail>(`/portal/publishing/${id}/write`, {
        method: "POST",
      });
    });
  }

  async function publish() {
    setAsking(null);
    const channels = chosen;
    const ok = await run(async () => {
      // What goes out is always what is on the screen.
      show(await put(draft!));
      return api<PublishDetail>(`/portal/publishing/${id}/publish`, {
        method: "POST",
        body: { channels },
      });
    });
    if (ok) toast.success("Posting now. This can take a minute or two.");
  }

  async function check(post: PublishPost, online: boolean) {
    setBusy(true);
    try {
      setData(
        await api<PublishDetail>(`/portal/publication-posts/${post.id}/check`, {
          method: "POST",
          body: { online },
        }),
      );
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function setNotPublishing(notPublishing: boolean) {
    setBusy(true);
    try {
      const d = await api<PublishDetail>(
        `/portal/publishing/${id}/not-publishing`,
        { method: "PUT", body: { notPublishing } },
      );
      setData(d);
      toast.success(
        notPublishing ? 'Moved to "Not publishing"' : 'Moved to "To publish"',
      );
      if (notPublishing && !dirty) router.push("/publish/");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function addPhotos(files: File[]) {
    if (!files.length) return;
    setUploading(true);
    try {
      const room = MAX_PHOTOS - draft!.photoUrls.length;
      for (const [i, file] of files.entries()) {
        const url = await uploadFile("publish-photos", file);
        setAdded((a) => [...a, url]);
        if (i < room)
          setDraft((d) => d && { ...d, photoUrls: [...d.photoUrls, url] });
      }
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setUploading(false);
    }
  }

  function move(index: number, by: number) {
    const next = [...draft!.photoUrls];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    set({ photoUrls: next });
  }

  return (
    <div className="mx-auto max-w-[1100px] space-y-6">
      <Breadcrumb
        parent="Publish"
        href="/publish/"
        current={data.project.title ?? "Untitled project"}
      />
      <PageHeader
        title={data.project.title ?? "Untitled project"}
        description={[
          data.project.organiser,
          formatDateTime(data.project.startAt),
          data.project.locationName,
        ]
          .filter(Boolean)
          .join(" · ")}
        actions={
          data.posts.length === 0 ? (
            <Button
              variant="outline"
              disabled={locked}
              onClick={() => void setNotPublishing(!data.notPublishing)}
            >
              {data.notPublishing
                ? "Move back to To publish"
                : "Don't publish this project"}
            </Button>
          ) : null
        }
      />

      <Section
        title="Publish for"
        hint="Decides which social media pages and which website it goes to."
      >
        <RadioGroup
          value={draft.brand}
          aria-label="Publish for"
          disabled={locked}
          onValueChange={(v) => {
            set({ brand: v as PublishBrand });
            setSkipped([]);
          }}
        >
          {(Object.keys(BRAND_NAME) as PublishBrand[]).map((b) => (
            <label key={b} className="flex items-center gap-3 text-body-md">
              <RadioGroupItem value={b} />
              {BRAND_NAME[b]}
            </label>
          ))}
        </RadioGroup>
      </Section>

      <Section
        title="Text"
        hint="Written from the project report with your own prompts. Check the names, numbers and facts before you publish."
      >
        {writing ? (
          <p
            role="status"
            className="flex items-center gap-3 rounded-md bg-muted p-4 text-body-md"
          >
            <Loader2Icon className="size-5 animate-spin" />
            Writing the caption and blog post. This takes about a minute.
          </p>
        ) : data.textStatus === "FAILED" ? (
          <p
            role="status"
            className="flex gap-3 rounded-md bg-warning-light p-4 text-body-md text-warning"
          >
            <TriangleAlertIcon className="size-5 shrink-0" />
            The text couldn&apos;t be written this time. Try again, or type it
            yourself.
          </p>
        ) : null}
        <div>
          <Button
            variant="outline"
            disabled={locked || !data.connected}
            onClick={() => (hasText ? setAsking("write") : void write())}
          >
            <RefreshCwIcon />
            {hasText ? "Write it again" : "Write the text for me"}
          </Button>
        </div>
        <div className="space-y-2">
          <Label htmlFor="p-caption">
            Caption for Facebook, LinkedIn and Instagram
          </Label>
          <Textarea
            id="p-caption"
            rows={12}
            maxLength={5000}
            disabled={locked}
            value={draft.caption}
            onChange={(e) => set({ caption: e.target.value })}
          />
          <p className="text-body-sm text-muted-foreground">
            {draft.caption.trim().length.toLocaleString("en-GB")} characters.
            Instagram takes up to 2,200 and LinkedIn up to 3,000.
          </p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="p-title">Blog title for the website</Label>
          <Input
            id="p-title"
            maxLength={200}
            disabled={locked}
            value={draft.blogTitle}
            onChange={(e) => set({ blogTitle: e.target.value })}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="p-post">Blog post for the website</Label>
          <Textarea
            id="p-post"
            rows={16}
            maxLength={20000}
            disabled={locked}
            value={draft.blogPost}
            onChange={(e) => set({ blogPost: e.target.value })}
          />
        </div>
      </Section>

      <Section
        title={`Photos (${draft.photoUrls.length} of up to ${MAX_PHOTOS})`}
        hint="The first photo is the main one, and the only one LinkedIn shows. Instagram crops photos to an upright shape."
      >
        {draft.photoUrls.length ? (
          <ol className="grid grid-cols-5 gap-3">
            {draft.photoUrls.map((url, i) => (
              <li
                key={url}
                className="overflow-hidden rounded-md border bg-card"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={url}
                  alt={`Photo ${i + 1}`}
                  className="aspect-square w-full object-cover"
                />
                <div className="flex items-center justify-between p-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    disabled={locked || i === 0}
                    aria-label={`Move photo ${i + 1} earlier`}
                    onClick={() => move(i, -1)}
                  >
                    <ArrowLeftIcon />
                  </Button>
                  <button
                    type="button"
                    disabled={locked}
                    className="text-body-sm-strong text-link hover:underline"
                    aria-label={`Remove photo ${i + 1}`}
                    onClick={() =>
                      set({
                        photoUrls: draft.photoUrls.filter((u) => u !== url),
                      })
                    }
                  >
                    Remove
                  </button>
                  <Button
                    variant="ghost"
                    size="icon"
                    disabled={locked || i === draft.photoUrls.length - 1}
                    aria-label={`Move photo ${i + 1} later`}
                    onClick={() => move(i, 1)}
                  >
                    <ArrowRightIcon />
                  </Button>
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-body-md text-muted-foreground">
            No photos chosen yet.
          </p>
        )}
        {unpicked.length ? (
          <div className="space-y-2">
            <p className="text-body-sm-strong text-contrast">
              Not used. Click a photo to add it.
            </p>
            <div className="grid grid-cols-8 gap-2">
              {unpicked.map((url, i) => (
                <button
                  key={url}
                  type="button"
                  disabled={locked || draft.photoUrls.length >= MAX_PHOTOS}
                  aria-label={`Add unused photo ${i + 1}`}
                  onClick={() => set({ photoUrls: [...draft.photoUrls, url] })}
                  className="overflow-hidden rounded-sm border opacity-70 hover:opacity-100 disabled:opacity-40"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={url}
                    alt=""
                    loading="lazy"
                    className="aspect-square w-full object-cover"
                  />
                </button>
              ))}
            </div>
          </div>
        ) : null}
        <div className="flex items-center gap-3">
          <Button
            variant="outline"
            disabled={locked || uploading}
            onClick={() => photoInput.current?.click()}
          >
            <ImagePlusIcon />
            {uploading ? "Uploading…" : "Upload photos"}
          </Button>
          <p className="text-body-sm text-muted-foreground">
            JPG, PNG or WebP, up to 5 MB each.
          </p>
        </div>
        <input
          ref={photoInput}
          type="file"
          hidden
          multiple
          data-testid="photo-input"
          accept="image/jpeg,image/png,image/webp"
          onChange={(e) => {
            void addPhotos([...(e.target.files ?? [])]);
            // So the same file can be chosen again.
            e.target.value = "";
          }}
        />
      </Section>

      <Section
        title={`Post to ${BRAND_NAME[draft.brand]}`}
        hint="Nothing is posted until you press Publish."
      >
        <ul className="divide-y rounded-md border">
          {CHANNELS.map((c) => {
            const post = postFor(c);
            const why = closed(c);
            return (
              <li key={c} className="space-y-2 px-4 py-3">
                <div className="flex min-h-9 flex-wrap items-center gap-3">
                  <label className="flex min-w-40 items-center gap-3 text-body-md">
                    <Checkbox
                      checked={chosen.includes(c)}
                      disabled={locked || why !== null}
                      onCheckedChange={(on) =>
                        setSkipped((s) =>
                          on === true ? s.filter((x) => x !== c) : [...s, c],
                        )
                      }
                    />
                    {CHANNEL_NAME[c]}
                  </label>
                  {post ? <PostBadge status={post.status} /> : null}
                  {post ? <PostLink post={post}>Open the post</PostLink> : null}
                  {why ? (
                    <span className="text-body-sm text-muted-foreground">
                      {why}
                    </span>
                  ) : null}
                </div>
                {post?.status === "FAILED" ? (
                  <p className="text-body-sm text-muted-foreground">
                    {post.error ? `${post.error} ` : ""}You can publish it
                    again.
                  </p>
                ) : null}
                {post?.status === "UNSURE" ? (
                  <div className="space-y-2 rounded-md bg-warning-light p-3 text-body-sm text-warning">
                    <p>
                      Make didn&apos;t confirm this post. Look at the page: is
                      the post there?
                    </p>
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => void check(post, true)}
                      >
                        <CheckIcon /> Yes, it&apos;s online
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => void check(post, false)}
                      >
                        No, it isn&apos;t there
                      </Button>
                    </div>
                  </div>
                ) : null}
                {c === "WEBSITE" && post?.status === "POSTED" ? (
                  <p className="text-body-sm text-muted-foreground">
                    The website can take a few minutes to show a new post.
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
        {data.posts.some((p) => p.status === "POSTED") ? (
          <p className="text-body-sm text-muted-foreground">
            To change or remove a post that is already online, do it on that
            page itself. Changes here don&apos;t reach it.
          </p>
        ) : null}
      </Section>

      <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 rounded-md border bg-card p-4">
        <p className="text-body-sm text-muted-foreground" aria-live="polite">
          {missing ??
            `Goes to ${BRAND_NAME[draft.brand]}: ${listed(chosen.map((c) => CHANNEL_NAME[c]))}.`}
        </p>
        <div className="flex gap-3">
          <Button
            variant="outline"
            disabled={locked || uploading || !dirty}
            onClick={() => void save()}
          >
            {dirty ? "Save" : "Saved"}
          </Button>
          <Button
            disabled={locked || uploading || missing !== null}
            onClick={() => setAsking("publish")}
          >
            <SendIcon /> Publish
          </Button>
        </div>
      </div>

      <AlertDialog
        open={asking !== null}
        onOpenChange={(open) => (open ? undefined : setAsking(null))}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {asking === "write"
                ? "Write the text again?"
                : `Publish for ${BRAND_NAME[draft.brand]}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {asking === "write"
                ? "The caption, blog title and blog post on this page are replaced with new ones."
                : `This posts to ${listed(chosen.map((c) => CHANNEL_NAME[c]))} now, and everyone can see it. You can't take it back from the portal.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void (asking === "write" ? write() : publish())}
            >
              {asking === "write" ? "Write again" : "Publish now"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
