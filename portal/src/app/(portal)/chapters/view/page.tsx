import { Suspense } from "react";
import { FullPageLoader } from "@/components/full-page-loader";
import { ChapterPage } from "./chapter-page";

// Static export can't pre-build a page per chapter, so the id is a query parameter.
export default function ChapterViewPage() {
  return (
    <Suspense fallback={<FullPageLoader />}>
      <ChapterPage />
    </Suspense>
  );
}
