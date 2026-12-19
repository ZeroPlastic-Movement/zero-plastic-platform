import Link from "next/link";
import { ArrowLeftIcon } from "lucide-react";

export function Breadcrumb({
  parent,
  href,
  current,
}: {
  parent: string;
  href: string;
  current?: string;
}) {
  return (
    <nav
      aria-label="Breadcrumb"
      className="flex items-center gap-2 text-body-sm text-foreground"
    >
      <Link
        href={href}
        className="flex items-center gap-2 hover:text-contrast hover:underline"
      >
        <ArrowLeftIcon className="size-4" />
        {parent}
      </Link>
      {current ? (
        <>
          <span aria-hidden>/</span>
          <span className="truncate">{current}</span>
        </>
      ) : null}
    </nav>
  );
}
