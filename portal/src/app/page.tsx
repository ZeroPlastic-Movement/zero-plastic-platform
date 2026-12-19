"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { FullPageLoader } from "@/components/full-page-loader";

export default function Home() {
  const { status } = useAuth();
  const router = useRouter();
  useEffect(() => {
    if (status === "signed-in") router.replace("/dashboard/");
    if (status === "signed-out") router.replace("/login/");
  }, [status, router]);
  return <FullPageLoader />;
}
