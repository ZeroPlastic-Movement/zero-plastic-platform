import { Suspense } from "react";
import { ClubSettings } from "./club-settings";

export default function ClubSettingsPage() {
  return (
    <Suspense>
      <ClubSettings />
    </Suspense>
  );
}
