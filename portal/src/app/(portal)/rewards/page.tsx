"use client";

import { Suspense } from "react";
import { FullPageLoader } from "@/components/full-page-loader";
import { RewardsPage } from "./rewards-page";

export default function Page() {
  return (
    <Suspense fallback={<FullPageLoader />}>
      <RewardsPage />
    </Suspense>
  );
}
