import { Suspense } from "react";
import { VolunteersList } from "./volunteers-list";

export default function VolunteersPage() {
  return (
    <Suspense>
      <VolunteersList />
    </Suspense>
  );
}
