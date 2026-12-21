import { Suspense } from "react";
import { DistrictSettings } from "./district-settings";

export default function DistrictSettingsPage() {
  return (
    <Suspense>
      <DistrictSettings />
    </Suspense>
  );
}
