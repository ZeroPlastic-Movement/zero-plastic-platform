"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { homeFor } from "@/lib/access";
import { useAuth } from "@/lib/auth";
import { FullPageLoader } from "@/components/full-page-loader";

export default function Home() {
  const { status, user } = useAuth();
  const router = useRouter();
  useEffect(() => {
    if (status === "signed-in" && user) router.replace(homeFor(user));
    if (status === "signed-out") router.replace("/login/");
  }, [status, user, router]);
  return <FullPageLoader />;
}
