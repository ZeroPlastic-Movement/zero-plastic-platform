import { Suspense } from "react";
import { NotificationsList } from "./notifications-list";

export default function NotificationsPage() {
  return (
    <Suspense>
      <NotificationsList />
    </Suspense>
  );
}
