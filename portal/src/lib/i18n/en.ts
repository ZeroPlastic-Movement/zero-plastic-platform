// English text for the portal menu. To translate the menu, copy this file (e.g. si.ts, ta.ts),
// keep the keys and change the words. Keys never change when a label is reworded.

export const nav = {
  // Sections
  "section.projects": "Projects",
  "section.volunteers": "Volunteers",
  "section.recognition": "Recognition",
  "section.district": "District",
  "section.admin": "Admin",
  // Items
  dashboard: "Dashboard",
  projects: "Projects",
  reports: "Reports",
  publish: "Publish",
  excellence: "Project excellence",
  partners: "Partners",
  messages: "Messages",
  volunteers: "Volunteers",
  exco: "Exco and board",
  meetings: "Meetings",
  retention: "Retention",
  oldApp: "Old app records",
  blacklist: "Blacklist",
  gems: "Gems",
  pointsApprovals: "Points approvals",
  volunteerOfTheMonth: "Volunteer of the month",
  letters: "Letters",
  chapters: "Chapters",
  districts: "Districts",
  gemTable: "Gem table",
  rewards: "Rewards",
  founderInbox: "Founder inbox",
  auditLog: "Audit log",
  portalUsers: "Portal users",
  districtSettings: "District settings",
  clubSettings: "Club settings",
} as const;

export type NavKey = keyof typeof nav;
