"use client";

import { Suspense } from "react";
import { FullPageLoader } from "@/components/full-page-loader";
import { MeetingsHome } from "./meetings-home";

export default function Page() {
  return (
    <Suspense fallback={<FullPageLoader />}>
      <MeetingsHome />
    </Suspense>
  );
}
