import { Suspense } from "react";
import { ChaptersList } from "./chapters-list";

export default function ChaptersPage() {
  return (
    <Suspense>
      <ChaptersList />
    </Suspense>
  );
}
