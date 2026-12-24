import type { Metadata } from "next";
import { DeleteAccount } from "./delete-account";

export const metadata: Metadata = {
  title: "Delete your account · ZeroPlastic One",
  description: "Delete your ZeroPlastic One Volunteer account and personal details.",
};

/** Public page (no login, no app needed): a Volunteer deletes their account with an emailed code. */
export default function DeleteAccountPage() {
  return <DeleteAccount />;
}
