import { ExternalLinkIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { PublishBrand, PublishChannel, PublishPost } from "@/lib/types";

export const BRAND_NAME: Record<PublishBrand, string> = {
  ZEROPLASTIC: "ZeroPlastic",
  IMPACT_CENTER: "Impact Center",
};

export const CHANNELS: PublishChannel[] = [
  "FACEBOOK",
  "LINKEDIN",
  "INSTAGRAM",
  "WEBSITE",
];

export const CHANNEL_NAME: Record<PublishChannel, string> = {
  FACEBOOK: "Facebook",
  LINKEDIN: "LinkedIn",
  INSTAGRAM: "Instagram",
  WEBSITE: "Website",
};

const STATUS: Record<PublishPost["status"], { label: string; tone: string }> = {
  POSTING: { label: "Posting…", tone: "outlined" },
  POSTED: { label: "Posted", tone: "brand" },
  FAILED: { label: "Not posted", tone: "amber" },
  UNSURE: { label: "Check this post", tone: "amber" },
};

export function PostBadge({ status }: { status: PublishPost["status"] }) {
  const s = STATUS[status];
  return <Badge data-tone={s.tone}>{s.label}</Badge>;
}

/** Opens the post itself, once it is online. */
export function PostLink({
  post,
  children,
}: {
  post: PublishPost;
  children: React.ReactNode;
}) {
  if (post.status !== "POSTED" || !post.link) return null;
  return (
    <a
      href={post.link}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 text-body-sm-strong text-link hover:underline"
    >
      {children}
      <ExternalLinkIcon className="size-4" />
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}
