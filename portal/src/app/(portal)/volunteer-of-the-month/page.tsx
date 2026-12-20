"use client";

import { Suspense } from "react";
import { FullPageLoader } from "@/components/full-page-loader";
import { MonthPage } from "./month-tabs";

export default function Page() {
  return (
    <Suspense fallback={<FullPageLoader />}>
      <MonthPage />
    </Suspense>
  );
}
