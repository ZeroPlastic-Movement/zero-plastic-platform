import { ClubOptions } from "@/components/club-options";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useClubSide } from "@/lib/club-side";
import type { ClubListItem } from "@/lib/types";

/** Value of `?clubId=` (and of the picker) for the list across every club. */
export const ALL_CLUBS = "all";
/** The list across the active or the pending clubs, whichever is chosen in the top bar. */
export const SIDE_CLUBS = "side";

/** The list of Volunteers without a club. */
export const INDEPENDENT_LIST = "/volunteers/?tab=independent";

/** The Volunteers page for one club or one of the two lists above. */
export function clubListHref(value: string) {
  return value === SIDE_CLUBS ? "/volunteers/" : `/volunteers/?clubId=${value}`;
}

export function ClubPicker({
  clubs,
  value,
  onChange,
}: {
  clubs: ClubListItem[];
  value: string;
  onChange: (id: string) => void;
}) {
  const { on, side, pick } = useClubSide();
  return (
    <div className="w-[260px]">
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger aria-label="Club">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {on ? (
            <>
              <SelectItem value={SIDE_CLUBS}>
                {side === "active" ? "All active clubs" : "All pending clubs"}
              </SelectItem>
              <SelectItem value={ALL_CLUBS}>
                Every club, active and pending
              </SelectItem>
            </>
          ) : (
            <SelectItem value={ALL_CLUBS}>All clubs</SelectItem>
          )}
          <ClubOptions clubs={pick(clubs, value)} />
        </SelectContent>
      </Select>
    </div>
  );
}
