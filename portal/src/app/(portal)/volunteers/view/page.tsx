"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { IndependentProfile } from "./independent-profile";
import { VolunteerProfile } from "./volunteer-profile";

/** `?user=` opens a Volunteer without a club; `?clubId=&id=` one in a club. */
function Profile() {
  const userId = useSearchParams().get("user");
  return userId ? (
    <IndependentProfile key={userId} userId={userId} />
  ) : (
    <VolunteerProfile />
  );
}

export default function VolunteerProfilePage() {
  return (
    <Suspense>
      <Profile />
    </Suspense>
  );
}
