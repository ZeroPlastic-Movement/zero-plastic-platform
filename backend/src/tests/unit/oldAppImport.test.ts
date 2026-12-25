import { archiveSummary, buildArchive, compare, countedMarks, leftOut, namesAgree, oldMobile, repairedEmail, OldAppDump } from '../../services/oldAppImport';

// The portal reads the file in the browser. Loaded at run time because it lives outside this package.
const { readOldAppFile } = jest.requireActual<{ readOldAppFile: (sql: string) => OldAppDump }>('../../../../portal/src/lib/old-app-file');

const user = (id: number, over = {}) => ({ id, firstName: 'Amaya', lastName: 'Perera', email: `v${id}@example.org`, mobile: '771234567', countryCode: '+94', organisation: null, district: null, createdAt: '2024-01-10 05:00:00', ...over });
const project = (id: number, over = {}) => ({ id, name: `Project ${id}`, marks: 100, startAt: '2024-02-01 09:00:00', endAt: '2024-02-01 11:00:00', place: null, ...over });

describe('old app marks', () => {
  it('adds hand-added marks to attendance, but not on top of the full marks given for a missing check-out', () => {
    const base = { checkedIn: true, assigned: 100 };
    expect(countedMarks({ ...base, checkedOut: true, attended: 50, hand: 50 })).toBe(100);
    expect(countedMarks({ ...base, checkedOut: true, attended: 100, hand: 0 })).toBe(100);
    expect(countedMarks({ ...base, checkedOut: false, attended: 0, hand: 0 })).toBe(100);
    expect(countedMarks({ ...base, checkedOut: false, attended: 0, hand: 100 })).toBe(100);
    expect(countedMarks({ ...base, checkedOut: false, attended: 0, hand: 200 })).toBe(200);
    expect(countedMarks({ checkedIn: false, checkedOut: false, attended: 0, hand: 150, assigned: 100 })).toBe(150);
  });

  it('builds entries, hours and the first date, and keeps check-ins of deleted projects', () => {
    const dump: OldAppDump = {
      users: [user(1), user(2, { createdAt: '2024-06-01 00:00:00' })],
      projects: [project(10), project(11, { marks: null })],
      attendance: [
        { projectId: 10, userId: 1, state: 2, marks: 75, inAt: '2024-02-01 09:10:00', outAt: '2024-02-01 10:40:00' },
        { projectId: 10, userId: 2, state: 1, marks: null, inAt: '2024-02-01 09:00:00', outAt: null },
        { projectId: 99, userId: 2, state: 2, marks: 80, inAt: '2024-03-01 09:00:00', outAt: '2024-03-04 09:00:00' },
        { projectId: 10, userId: 500, state: 1, marks: null, inAt: null, outAt: null },
      ],
      handMarks: [
        { projectId: 10, userId: 1, marks: 25, note: 'oc' },
        { projectId: 11, userId: 1, marks: 4150, note: 'Total of all attended projects' },
      ],
    };
    const a = buildArchive(dump);
    const entry = (v: number, p: number) => a.entries.find((e) => e.volunteerId === v && e.projectId === p);
    expect(a.entries).toHaveLength(4);
    expect(entry(1, 10)).toMatchObject({ marks: 100, minutes: 90, attendedMarks: 75, handMarks: 25, needsCheck: false });
    expect(entry(1, 11)).toMatchObject({ marks: 4150, needsCheck: true });
    expect(entry(2, 10)).toMatchObject({ marks: 100, minutes: 120, checkedOut: false });
    // Checked out days later, project details gone: no made-up hours.
    expect(entry(2, 99)).toMatchObject({ marks: 80, minutes: 0 });
    expect(a.projects.find((p) => p.id === 99)?.name).toBeNull();
    // First project before registration: that day counts. Sri Lankan 09:00 is 03:30 UTC.
    expect(a.volunteers[1].since?.toISOString()).toBe('2024-02-01T03:30:00.000Z');
    expect(a.volunteers[0].since?.toISOString()).toBe('2024-01-10T05:00:00.000Z');
    // Two people at most in each: none of these projects counts.
    expect(archiveSummary(a)).toMatchObject({ withHistory: 2, marks: 0, oldAppMarks: 4330, noCheckOut: { entries: 1, volunteers: 1, marksAdded: 100 }, notCounted: { projects: 3, volunteers: 2, marks: 4430 }, needsCheck: 0 });
  });

  it('leaves out test projects and projects with fewer than 4 people', () => {
    expect(leftOut({ name: 'Beach day', people: 4 })).toBeNull();
    expect(leftOut({ name: 'Beach day', people: 3 })).toBe('FEW_PEOPLE');
    for (const name of ['Test Event', 'app testing', 'TEST 2']) expect(leftOut({ name, people: 50 })).toBe('TEST');
    for (const name of ['Quiz contest', 'Latest news walk', 'Greatest clean-up']) expect(leftOut({ name, people: 50 })).toBeNull();

    // People count whether they checked in or got marks by hand. A test project's date isn't "Volunteer since".
    const a = buildArchive({
      users: [1, 2, 3, 4].map((id) => user(id, { createdAt: '2024-06-01 00:00:00' })),
      projects: [project(10), project(11, { name: 'Test event', startAt: '2023-01-01 09:00:00' })],
      attendance: [1, 2].map((userId) => ({ projectId: 10, userId, state: 2 as const, marks: 100, inAt: null, outAt: null })),
      handMarks: [...[3, 4].map((userId) => ({ projectId: 10, userId, marks: 100, note: null })), { projectId: 11, userId: 1, marks: 1000, note: null }],
    });
    expect(a.projects.map((p) => [p.people, p.bothPeople, p.leftOut])).toEqual([[4, 2, null], [1, 0, 'TEST']]);
    expect(a.volunteers[0].since?.toISOString()).toBe('2024-02-01T03:30:00.000Z');
    expect(archiveSummary(a)).toMatchObject({ marks: 400, notCounted: { projects: 1, marks: 1000 } });
  });
});

describe('matching old records to accounts', () => {
  const old = { email: 'amaya@gmail.com', mobile: '+94771234567', firstName: 'amaya', lastName: 'perera' };
  it('links by itself only when the email and the mobile or name agree', () => {
    expect(compare({ email: 'Amaya@gmail.com', phone: '+94771234567', name: 'Somebody' }, old).automatic).toBe(true);
    expect(compare({ email: 'amaya@gmail.com', phone: '+94770000000', name: 'A. Perera' }, old).automatic).toBe(true);
    expect(compare({ email: 'amaya@gmail.com', phone: '+94770000000', name: 'Nimal Silva' }, old).automatic).toBe(false);
    expect(compare({ email: 'other@gmail.com', phone: '+94771234567', name: 'Amaya Perera' }, old)).toMatchObject({ automatic: false, mobile: true, name: true });
    expect(compare({ email: null, phone: null, name: null }, { ...old, email: null, mobile: null }).automatic).toBe(false);
  });
  it('spots mistyped emails, compares names and reads old numbers', () => {
    for (const d of ['gamil.com', 'gmail.con', 'gmai.com', 'gmail', 'gmailcom', 'gmil.com', 'gmail.co']) expect(repairedEmail(`a@${d}`)).toBe('a@gmail.com');
    for (const d of ['mail.com', 'email.com', 'stu.cmb.ac.lk']) expect(repairedEmail(`a@${d}`)).toBe(`a@${d}`);
    expect(namesAgree('K. A. Silva', 'K. A. Fernando')).toBe(false);
    expect(namesAgree('Nimal Silva', 'nimal s')).toBe(true);
    expect(oldMobile('+94', '771234567')).toBe('+94771234567');
    expect(oldMobile('+(94)', '771234567')).toBe('+94771234567');
    expect(oldMobile('+94', '77123456')).toBeNull();
  });
});

describe('reading the old database file', () => {
  const sql = [
    "INSERT INTO `districts` (`id`, `name`) VALUES\n(1, 'Galle');",
    "INSERT INTO `organizations` (`id`, `organization_name`) VALUES\n(5, 'Law Students\\' Association (ZPM)');",
    'INSERT INTO `users` (`id`, `f_name`, `l_name`, `mobile`, `type`, `organization_id`, `district_id`, `email`, `password`, `country_code`, `created_at`) VALUES',
    "(1, 'O\\'Neil', 'It''s; (x),', 771234567, 0, 5, 1, 'a@b.lk', 'SECRETHASH', '+94', '2024-01-01 00:00:00'),",
    "(2, 'Office', 'Login', 771234567, 1, 5, 1, 'o@b.lk', 'SECRETHASH', '+94', NULL);",
    'INSERT INTO `events` (`id`, `name`, `address_1`, `address_2`, `start_time`, `end_time`, `event_score`) VALUES',
    "(7, 'Beach\\nclean-up', 'Beach Rd', NULL, '2024-02-01 09:00:00', '2024-02-01 11:00:00', 100.00);",
    "INSERT INTO `user_events` (`id`, `event_id`, `user_id`, `event_score`, `check_in`) VALUES\n(3, 7, 1, 50, 2),\n(4, 7, 1, NULL, 0);",
    "INSERT INTO `user_event_attendance` (`id`, `userEvent_id`, `type`, `date_time`) VALUES\n(1, 3, 0, '2024-02-01 09:00:00');",
    "INSERT INTO `user_event_attendance` (`id`, `userEvent_id`, `type`, `date_time`) VALUES\n(2, 3, 1, '2024-02-01 10:00:00');",
    "INSERT INTO `commitee_members` (`id`, `event_id`, `user_id`, `score`, `activity`) VALUES\n(1, 7, 1, 50.00, 'oc');\n",
  ].join('\n');
  it('keeps Volunteers and marks, and never passwords or office logins', () => {
    const d = readOldAppFile(sql);
    expect(d.users).toEqual([expect.objectContaining({ id: 1, firstName: "O'Neil", lastName: "It's; (x),", organisation: "Law Students' Association (ZPM)", district: 'Galle' })]);
    expect(d.projects[0]).toMatchObject({ id: 7, name: 'Beach\nclean-up', marks: 100, place: 'Beach Rd' });
    expect(d.attendance).toEqual([{ projectId: 7, userId: 1, state: 2, marks: 50, inAt: '2024-02-01 09:00:00', outAt: '2024-02-01 10:00:00' }]);
    expect(d.handMarks).toEqual([{ projectId: 7, userId: 1, marks: 50, note: 'oc' }]);
    expect(JSON.stringify(d)).not.toContain('SECRETHASH');
    expect(() => readOldAppFile(sql.slice(0, -12))).toThrow('ends too early');
  });
});
