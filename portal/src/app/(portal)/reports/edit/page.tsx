import { Suspense } from "react";
import { ReportEditor } from "./report-editor";

export default function ReportEditPage() {
  return (
    <Suspense>
      <ReportEditor />
    </Suspense>
  );
}
