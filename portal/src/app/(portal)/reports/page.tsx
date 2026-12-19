import { Suspense } from "react";
import { ReportsList } from "./reports-list";

export default function ReportsPage() {
  return (
    <Suspense>
      <ReportsList />
    </Suspense>
  );
}
