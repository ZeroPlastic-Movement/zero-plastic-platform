"use client";

import { Suspense } from "react";
import { FullPageLoader } from "@/components/full-page-loader";
import { CoordinatorsRecord } from "./coordinators-record";

export default function Page() {
  return (
    <Suspense fallback={<FullPageLoader />}>
      <CoordinatorsRecord />
    </Suspense>
  );
}
