"use client";

import { Fragment, useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { AppSidebar } from "@/components/app-sidebar";
import { FullPageLoader } from "@/components/full-page-loader";
import { TopBar } from "@/components/top-bar";
import { homeFor, isPublisherOnly } from "@/lib/access";
import { useAuth } from "@/lib/auth";
import { ClubSideProvider, useClubSide } from "@/lib/club-side";

/** What a Social Media Manager can open. */
const PUBLISHER_PAGES = ["/publish", "/notifications"];

export default function PortalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { status, user } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const closed =
    !!user &&
    isPublisherOnly(user) &&
    !PUBLISHER_PAGES.some((p) => pathname.startsWith(p));

  useEffect(() => {
    if (status === "signed-out") router.replace("/login/");
  }, [status, router]);

  useEffect(() => {
    if (user && closed) router.replace(homeFor(user));
  }, [user, closed, router]);

  if (status !== "signed-in" || !user || closed) return <FullPageLoader />;

  return (
    <div className="flex min-h-screen">
      <AppSidebar user={user} />
      <div className="flex min-w-0 flex-1 flex-col">
        <ClubSideProvider user={user}>
          {(ready) => (
            <>
              <TopBar user={user} />
              {/* isolate: maps and pinned bars inside a page stay under the top bar */}
              <main className="isolate min-w-0 flex-1 px-10 py-8">
                {ready ? <SidePage>{children}</SidePage> : null}
              </main>
            </>
          )}
        </ClubSideProvider>
      </div>
    </div>
  );
}

/** Filters, pages and selections start again when the clubs switch between active and pending. */
function SidePage({ children }: { children: React.ReactNode }) {
  const { side } = useClubSide();
  return <Fragment key={side}>{children}</Fragment>;
}
