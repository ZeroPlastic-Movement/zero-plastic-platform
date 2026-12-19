"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { AppSidebar } from "@/components/app-sidebar";
import { FullPageLoader } from "@/components/full-page-loader";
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
      <main className="min-w-0 flex-1 px-10 py-10">{children}</main>
    </div>
  );
}
