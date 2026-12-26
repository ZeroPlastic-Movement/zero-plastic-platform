import { Fragment } from "react";
import {
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
} from "@/components/ui/select";
import { groupClubs, type GroupableClub } from "@/lib/clubs";

/**
 * The clubs inside a club dropdown. The super admin gets active clubs first, then the pending ones;
 * for everyone else (and until a club is marked active) it is one plain list.
 */
export function ClubOptions<T extends GroupableClub>({
  clubs,
  label = (c) => c.name,
}: {
  clubs: T[];
  label?: (club: T) => string;
}) {
  const item = (c: T) => (
    <SelectItem key={c.id} value={c.id}>
      {label(c)}
    </SelectItem>
  );
  const groups = groupClubs(clubs);
  if (!groups) return <>{clubs.map(item)}</>;
  return (
    <>
      {groups.map((g, i) => (
        <Fragment key={g.title}>
          {i > 0 ? <SelectSeparator /> : null}
          <SelectGroup>
            <SelectLabel>
              {g.title} ({g.clubs.length})
            </SelectLabel>
            {g.clubs.map(item)}
          </SelectGroup>
        </Fragment>
      ))}
    </>
  );
}
