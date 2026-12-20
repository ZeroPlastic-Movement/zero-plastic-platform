import { Suspense } from "react";
import { MessagesHome } from "./messages-home";

export default function MessagesPage() {
  return (
    <Suspense>
      <MessagesHome />
    </Suspense>
  );
}
