import { Suspense } from "react";
import { ReportView } from "./report-view";

export default function ReportViewPage() {
  return (
    <Suspense>
      <ReportView />
    </Suspense>
  );
}
