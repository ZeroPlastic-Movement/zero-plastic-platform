import { Button } from "@/components/ui/button";

// The live ZeroPlastic One store pages. The API can override them (APP_STORE_URL, PLAY_STORE_URL).
const APP_STORE_URL = "https://apps.apple.com/app/id6450773604";
const PLAY_STORE_URL =
  "https://play.google.com/store/apps/details?id=lk.zeroplastic";

/** Download buttons for the Volunteer app, for public pages. */
export function AppLinks({
  links,
  className = "",
}: {
  links?: { ios: string | null; android: string | null };
  className?: string;
}) {
  return (
    <div className={`flex flex-wrap gap-2 ${className}`}>
      <Button asChild size="sm">
        <a
          href={links?.ios || APP_STORE_URL}
          target="_blank"
          rel="noreferrer"
        >
          Download on the App Store
        </a>
      </Button>
      <Button asChild size="sm">
        <a
          href={links?.android || PLAY_STORE_URL}
          target="_blank"
          rel="noreferrer"
        >
          Get it on Google Play
        </a>
      </Button>
    </div>
  );
}
