"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { canManageChapters, clubIds } from "@/lib/access";
import { useAuth } from "@/lib/auth";
import { ChapterMonthView } from "./chapter-month";
import { DistrictMonth, lastMonth } from "./month-page";

// Two levels: every chapter gets its own Volunteer of the month automatically; the District
// Director then picks one for the whole district (chapter winners are marked in that list).

export function MonthPage() {
  const { user } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const [defaultMonth] = useState(lastMonth);
  if (!user) return null;
  const district = canManageChapters(user);
  const chapter = district || clubIds(user).length > 0;
  const view =
    district && params.get("view") !== "chapter" ? "district" : "chapter";

  return (
    <div className="mx-auto max-w-[1100px] space-y-6">
      <PageHeader
        title="Volunteer of the month"
        description="Ranked by participation, reliability, leadership, environment, peer nominations and community service."
      />
      {district && chapter ? (
        <Tabs
          value={view}
          onValueChange={(v) => {
            const qs = new URLSearchParams(params.toString());
            qs.set("view", v);
            router.replace(`/volunteer-of-the-month/?${qs}`);
          }}
        >
          <TabsList>
            <TabsTrigger value="district">District</TabsTrigger>
            <TabsTrigger value="chapter">Chapters</TabsTrigger>
          </TabsList>
        </Tabs>
      ) : null}
      {view === "district" ? (
        <DistrictMonth />
      ) : (
        <ChapterMonthView defaultMonth={defaultMonth} />
      )}
    </div>
  );
}
