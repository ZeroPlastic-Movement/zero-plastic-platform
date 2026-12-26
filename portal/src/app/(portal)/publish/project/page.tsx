import { Suspense } from "react";
import { PublishEditor } from "./publish-editor";

export default function PublishProjectPage() {
  return (
    <Suspense>
      <PublishEditor />
    </Suspense>
  );
}
