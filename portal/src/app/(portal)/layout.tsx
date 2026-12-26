"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { AppSidebar } from "@/components/app-sidebar";
import { FullPageLoader } from "@/components/full-page-loader";
import { TopBar } from "@/components/top-bar";
import { useAuth } from "@/lib/auth";

export default function PortalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { status, user } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (status === "signed-out") router.replace("/login/");
  }, [status, router]);

  if (status !== "signed-in" || !user) return <FullPageLoader />;

  return (
    <div className="flex min-h-screen">
      <AppSidebar user={user} />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar user={user} />
        {/* isolate: maps and pinned bars inside a page stay under the top bar */}
        <main className="isolate min-w-0 flex-1 px-10 py-8">{children}</main>
      </div>
    </div>
  );
}
