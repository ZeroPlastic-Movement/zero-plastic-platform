import { Suspense } from "react";
import { MarksPage } from "./marks-page";

export default function ReportMarksPage() {
  return (
    <Suspense>
      <MarksPage />
    </Suspense>
  );
}
