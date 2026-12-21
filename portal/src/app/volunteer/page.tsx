import type { Metadata } from "next";
import { Suspense } from "react";
import { FullPageLoader } from "@/components/full-page-loader";
import { VolunteerProfile } from "./volunteer-profile";

export const metadata: Metadata = {
  title: "Volunteer profile · Zero Plastic Movement",
  description: "A Zero Plastic Movement Volunteer's projects, roles and volunteer points.",
  robots: { index: false, follow: false },
};

/** Public page (no login): a Volunteer's shared profile, /volunteer/?id=<code>. */
export default function VolunteerProfilePage() {
  return (
    <Suspense fallback={<FullPageLoader />}>
      <VolunteerProfile />
    </Suspense>
  );
}
