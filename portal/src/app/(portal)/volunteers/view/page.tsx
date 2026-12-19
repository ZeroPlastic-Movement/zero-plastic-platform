import { Suspense } from "react";
import { VolunteerProfile } from "./volunteer-profile";

export default function VolunteerProfilePage() {
  return (
    <Suspense>
      <VolunteerProfile />
    </Suspense>
  );
}
