import type { ProjectVolunteerRow } from "@/lib/types";

const CAME = ["ATTENDED", "LEFT_EARLY", "NO_CHECK_OUT"];

export type Stage = "upcoming" | "live" | "ended";

/** Clubs with how many Volunteers each, most first. */
function byClub(rows: ProjectVolunteerRow[]) {
  const clubs = new Map<string, { name: string; count: number }>();
  for (const r of rows) {
    const key = r.club?.id ?? "";
    const c = clubs.get(key) ?? { name: r.club?.name ?? "No club", count: 0 };
    clubs.set(key, { ...c, count: c.count + 1 });
  }
  return [...clubs.values()].sort(
    (a, b) => b.count - a.count || a.name.localeCompare(b.name),
  );
}

/**
 * How many Volunteers are from the club that published the project, how many are external participants,
 * and from which clubs. A national project has no publishing club (`host` null): every club is listed.
 */
export function WhereFrom({
  rows,
  host,
  stage,
}: {
  rows: ProjectVolunteerRow[];
  host: string | null;
  stage: Stage;
}) {
  const going = rows.filter((r) => r.rsvp === "GOING");
  // Undefined for a moment after a release, until the server has it too.
  if (!going.length || going[0].external === undefined) return null;
  const isHere = (r: ProjectVolunteerRow) =>
    stage === "ended"
      ? r.status !== null && CAME.includes(r.status)
      : r.attendance !== null;
  // After the project, those who came are what counts; before it, those who say they're coming.
  const counted = stage === "ended" ? going.filter(isHere) : going;
  const external = counted.filter((r) => r.external);
  const own = counted.filter((r) => !r.external);
  const share = counted.length
    ? Math.round((external.length / counted.length) * 100)
    : 0;
  const who =
    stage === "ended" ? "Volunteers who came" : "Volunteers going";

  const numbers = (isExternal: boolean) => {
    const all = going.filter((r) => Boolean(r.external) === isExternal);
    const here = all.filter(isHere).length;
    return (
      <>
        <p className="mt-1 text-heading-lg text-contrast">
          {stage === "ended" ? `${here} came` : `${all.length} going`}
        </p>
        {stage === "upcoming" ? null : (
          <p className="text-body-md">
            {stage === "ended"
              ? `${all.length} said they were going`
              : `${here} checked in`}
          </p>
        )}
      </>
    );
  };

  const clubs = byClub(host ? external : counted);
  const list = (
    <ul
      className={`max-h-52 space-y-1 overflow-y-auto text-body-md ${host ? "" : "mt-4 max-w-md"}`}
    >
      {clubs.map((c, i) => (
        <li key={i} className="flex justify-between gap-4 pr-2">
          <span>{c.name}</span>
          <span className="text-body-md-strong text-contrast">{c.count}</span>
        </li>
      ))}
    </ul>
  );

  return (
    <section className="rounded-md border bg-card p-6">
      <h2 className="text-heading-sm text-contrast">
        Where Volunteers come from
      </h2>
      {host ? (
        <>
          <p className="mt-1 text-body-md text-muted-foreground">
            {!counted.length
              ? "Nobody came to this project."
              : external.length
                ? `${share}% of the ${who} are external participants.`
                : `All the ${who} are from ${host}.`}
          </p>
          <div
            aria-hidden
            className="mt-4 flex h-3 gap-0.5 overflow-hidden rounded-full bg-muted"
          >
            {own.length ? (
              <div className="bg-brand" style={{ flex: own.length }} />
            ) : null}
            {external.length ? (
              <div className="bg-info" style={{ flex: external.length }} />
            ) : null}
          </div>
          <div className="mt-4 grid gap-8 md:grid-cols-[1fr_1.6fr]">
            <div>
              <p className="flex items-center gap-2 text-body-md-strong text-contrast">
                <span className="size-3 shrink-0 rounded-full bg-brand" />
                {host}
              </p>
              {numbers(false)}
            </div>
            <div className="grid gap-6 md:grid-cols-[1fr_1.4fr] md:border-l md:pl-8">
              <div>
                <p className="flex items-center gap-2 text-body-md-strong text-contrast">
                  <span className="size-3 shrink-0 rounded-full bg-info" />
                  External participants
                </p>
                {numbers(true)}
              </div>
              {list}
            </div>
          </div>
        </>
      ) : (
        <>
          <p className="mt-1 text-body-md text-muted-foreground">
            {counted.length
              ? `${who}, by club.`
              : "Nobody came to this project."}
          </p>
          {list}
        </>
      )}
    </section>
  );
}
