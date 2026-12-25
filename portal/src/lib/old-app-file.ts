// Reads the previous app's database backup (a MySQL .sql file) in the browser and picks out only
// what the old app history needs. Passwords, sign-in tokens, codes and locations are never read
// into the result, so they never leave this computer.

type Row = Record<string, string | null>;

export interface OldAppFile {
  users: {
    id: number;
    firstName: string;
    lastName: string;
    email: string;
    mobile: string;
    countryCode: string;
    organisation: string | null;
    district: string | null;
    createdAt: string | null;
  }[];
  projects: {
    id: number;
    name: string;
    marks: number | null;
    startAt: string | null;
    endAt: string | null;
    place: string | null;
  }[];
  attendance: {
    projectId: number;
    userId: number;
    state: 1 | 2;
    marks: number | null;
    inAt: string | null;
    outAt: string | null;
  }[];
  handMarks: {
    projectId: number;
    userId: number;
    marks: number | null;
    note: string | null;
  }[];
}

const ESCAPES: Record<string, string> = {
  n: "\n",
  r: "\r",
  t: "\t",
  "0": "",
  b: "",
  Z: "",
};

/** All rows of one table, with only the wanted columns kept. */
function readTable(sql: string, table: string, columns: string[]): Row[] {
  const rows: Row[] = [];
  const start = `INSERT INTO \`${table}\` (`;
  let at = nextStatement(sql, start, 0);
  while (at !== -1) {
    let i = at + start.length;
    const close = sql.indexOf(")", i);
    const names = sql
      .slice(i, close)
      .split(",")
      .map((c) => c.trim().replace(/`/g, ""));
    const wanted = names.map((n) => columns.includes(n));
    for (const c of columns)
      if (!names.includes(c))
        throw new Error(`The table "${table}" has no "${c}" column.`);
    i = sql.indexOf("VALUES", close) + "VALUES".length;

    // One "(...)" at a time, until the ";" that ends the statement.
    for (;;) {
      while (i < sql.length && sql[i] !== "(" && sql[i] !== ";") i++;
      if (i >= sql.length)
        throw new Error("The file ends too early. Export it again.");
      if (sql[i] === ";") break;
      i++;
      const row: Row = {};
      for (let col = 0; ; col++) {
        while (sql[i] === " ") i++;
        let value: string | null;
        if (sql[i] === "'") {
          i++;
          let out = "";
          let from = i;
          for (;;) {
            if (i >= sql.length)
              throw new Error("The file ends too early. Export it again.");
            const ch = sql[i];
            if (ch === "\\") {
              const next = sql[i + 1];
              out += sql.slice(from, i) + (ESCAPES[next] ?? next);
              i += 2;
              from = i;
            } else if (ch === "'") {
              if (sql[i + 1] !== "'") break;
              out += sql.slice(from, i + 1);
              i += 2;
              from = i;
            } else i++;
          }
          value = out + sql.slice(from, i);
          i++;
        } else {
          const from = i;
          while (i < sql.length && sql[i] !== "," && sql[i] !== ")") i++;
          const raw = sql.slice(from, i).trim();
          value = raw === "NULL" ? null : raw;
        }
        if (wanted[col]) row[names[col]] = value;
        while (sql[i] === " ") i++;
        if (sql[i] === ")") {
          if (col !== names.length - 1)
            throw new Error(`A row in "${table}" couldn't be read.`);
          i++;
          break;
        }
        if (i >= sql.length)
          throw new Error("The file ends too early. Export it again.");
        if (sql[i] !== ",")
          throw new Error(`A row in "${table}" couldn't be read.`);
        i++;
      }
      rows.push(row);
    }
    at = nextStatement(sql, start, i);
  }
  return rows;
}

/** Statements start a line. (The same words inside someone's text don't count.) */
function nextStatement(sql: string, start: string, from: number): number {
  if (from === 0 && sql.startsWith(start)) return 0;
  const at = sql.indexOf(`\n${start}`, from);
  return at === -1 ? -1 : at + 1;
}

const num = (v: string | null) => (v === null || v === "" ? null : Number(v));

export function readOldAppFile(sql: string): OldAppFile {
  const users = readTable(sql, "users", [
    "id",
    "f_name",
    "l_name",
    "mobile",
    "country_code",
    "email",
    "type",
    "organization_id",
    "district_id",
    "created_at",
  ]);
  const events = readTable(sql, "events", [
    "id",
    "name",
    "address_1",
    "address_2",
    "start_time",
    "end_time",
    "event_score",
  ]);
  if (!users.length || !events.length)
    throw new Error("This isn't the old app's database file.");
  const names = (table: string, column: string) =>
    new Map(readTable(sql, table, ["id", column]).map((r) => [r.id, r[column]]));
  const organisations = names("organizations", "organization_name");
  const districts = names("districts", "name");

  // First check-in and last check-out of each attendance row.
  const times = new Map<string, { inAt: string | null; outAt: string | null }>();
  for (const a of readTable(sql, "user_event_attendance", [
    "userEvent_id",
    "type",
    "date_time",
  ])) {
    const t = times.get(a.userEvent_id!) ?? { inAt: null, outAt: null };
    if (a.type === "0") {
      if (!t.inAt || a.date_time! < t.inAt) t.inAt = a.date_time;
    } else if (!t.outAt || a.date_time! > t.outAt) t.outAt = a.date_time;
    times.set(a.userEvent_id!, t);
  }

  return {
    // type 1 is an office login, not a Volunteer.
    users: users
      .filter((u) => u.type === "0")
      .map((u) => ({
        id: Number(u.id),
        firstName: u.f_name ?? "",
        lastName: u.l_name ?? "",
        email: u.email ?? "",
        mobile: u.mobile ?? "",
        countryCode: u.country_code ?? "",
        organisation: organisations.get(u.organization_id) ?? null,
        district: districts.get(u.district_id) ?? null,
        createdAt: u.created_at,
      })),
    projects: events.map((e) => ({
      id: Number(e.id),
      name: e.name ?? "",
      marks: num(e.event_score),
      startAt: e.start_time,
      endAt: e.end_time,
      place:
        [e.address_1, e.address_2].filter(Boolean).join(", ").slice(0, 500) ||
        null,
    })),
    // check_in: 1 = checked in, 2 = checked out. 0 only said they were interested or going.
    attendance: readTable(sql, "user_events", [
      "id",
      "event_id",
      "user_id",
      "event_score",
      "check_in",
    ])
      .filter((r) => r.check_in === "1" || r.check_in === "2")
      .map((r) => ({
        projectId: Number(r.event_id),
        userId: Number(r.user_id),
        state: Number(r.check_in) as 1 | 2,
        marks: num(r.event_score),
        inAt: times.get(r.id!)?.inAt ?? null,
        outAt: times.get(r.id!)?.outAt ?? null,
      })),
    handMarks: readTable(sql, "commitee_members", [
      "event_id",
      "user_id",
      "score",
      "activity",
    ]).map((r) => ({
      projectId: Number(r.event_id),
      userId: Number(r.user_id),
      marks: num(r.score),
      note: r.activity,
    })),
  };
}
