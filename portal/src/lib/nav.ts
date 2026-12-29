import type { ComponentType } from "react";
import {
  AwardIcon,
  BanIcon,
  BriefcaseIcon,
  CalendarCheckIcon,
  Building2Icon,
  ClipboardCheckIcon,
  FileSignatureIcon,
  GaugeIcon,
  GemIcon,
  GiftIcon,
  HandshakeIcon,
  HeartPulseIcon,
  HistoryIcon,
  HouseIcon,
  InboxIcon,
  ListChecksIcon,
  ScrollTextIcon,
  Share2Icon,
  MapIcon,
  MegaphoneIcon,
  TrophyIcon,
  UserCogIcon,
  UsersIcon,
  UsersRoundIcon,
} from "lucide-react";
import {
  canManageChapters,
  canPublish,
  canSeeOldApp,
  canSeeVolunteers,
  isNational,
  isPublisherOnly,
  projectIds,
} from "./access";
import type { NavKey } from "./i18n/en";
import type { PortalUser } from "./types";

// The portal menu. To add a page: add its label to lib/i18n/en.ts, then add one line to the
// right section below (or a new section). Who sees it is decided by `show`; a section with
// no visible items is hidden.

export interface NavItem {
  key: NavKey;
  href: string;
  icon: ComponentType<{ className?: string }>;
  show: (user: PortalUser) => boolean;
}

export interface NavSection {
  /** No key = items shown at the top without a heading. */
  key?: NavKey;
  items: NavItem[];
}

const leads = canSeeVolunteers;
const projectPeople = (u: PortalUser) =>
  canSeeVolunteers(u) || projectIds(u).length > 0;
const district = canManageChapters;
// A Social Media Manager only has the Publish page.
const notPublisherOnly = (u: PortalUser) => !isPublisherOnly(u);
const admin = (u: PortalUser) => u.isSuperAdmin;
const messengers = (u: PortalUser) =>
  isNational(u) || u.roles.some((r) => r.scope === "CLUB" || r.isCoordinator);

export const NAV: NavSection[] = [
  {
    items: [
      {
        key: "dashboard",
        href: "/dashboard/",
        icon: HouseIcon,
        show: notPublisherOnly,
      },
    ],
  },
  {
    key: "section.projects",
    items: [
      {
        key: "projects",
        href: "/projects/",
        icon: BriefcaseIcon,
        show: projectPeople,
      },
      {
        key: "reports",
        href: "/reports/",
        icon: ClipboardCheckIcon,
        show: projectPeople,
      },
      {
        key: "publish",
        href: "/publish/",
        icon: Share2Icon,
        show: canPublish,
      },
      // Only the menu item is limited to District Directors and above. Clubs open their
      // report from the project's Report tab, evaluators open their work from the alert.
      {
        key: "excellence",
        href: "/excellence/",
        icon: GaugeIcon,
        show: district,
      },
      { key: "partners", href: "/partners/", icon: HandshakeIcon, show: leads },
      {
        key: "messages",
        href: "/messages/",
        icon: MegaphoneIcon,
        show: messengers,
      },
    ],
  },
  {
    key: "section.volunteers",
    items: [
      { key: "volunteers", href: "/volunteers/", icon: UsersIcon, show: leads },
      { key: "exco", href: "/exco/", icon: UsersRoundIcon, show: leads },
      {
        key: "meetings",
        href: "/meetings/",
        icon: CalendarCheckIcon,
        show: leads,
      },
      {
        key: "retention",
        href: "/retention/",
        icon: HeartPulseIcon,
        show: leads,
      },
      {
        key: "oldApp",
        href: "/old-app/",
        icon: HistoryIcon,
        show: canSeeOldApp,
      },
      { key: "blacklist", href: "/blacklist/", icon: BanIcon, show: district },
    ],
  },
  {
    key: "section.recognition",
    items: [
      { key: "gems", href: "/gems/", icon: GemIcon, show: leads },
      {
        key: "pointsApprovals",
        href: "/points-approvals/",
        icon: AwardIcon,
        show: district,
      },
      {
        key: "volunteerOfTheMonth",
        href: "/volunteer-of-the-month/",
        icon: TrophyIcon,
        show: leads,
      },
      {
        key: "letters",
        href: "/letters/",
        icon: FileSignatureIcon,
        show: leads,
      },
    ],
  },
  {
    key: "section.district",
    items: [
      {
        key: "chapters",
        href: "/chapters/",
        icon: Building2Icon,
        show: district,
      },
      {
        key: "districts",
        href: "/districts/",
        icon: MapIcon,
        show: isNational,
      },
    ],
  },
  {
    key: "section.admin",
    items: [
      {
        key: "portalUsers",
        href: "/admin/users/",
        icon: UserCogIcon,
        show: admin,
      },
      {
        key: "gemTable",
        href: "/gem-table/",
        icon: ListChecksIcon,
        show: admin,
      },
      { key: "rewards", href: "/rewards/", icon: GiftIcon, show: admin },
      {
        key: "founderInbox",
        href: "/founder-inbox/",
        icon: InboxIcon,
        show: admin,
      },
      {
        key: "auditLog",
        href: "/audit-log/",
        icon: ScrollTextIcon,
        show: admin,
      },
    ],
  },
];

/** Settings pages, linked from the top right instead of the menu. */
const SETTINGS: Omit<NavItem, "icon">[] = [
  { key: "districtSettings", href: "/district-settings/", show: district },
  { key: "clubSettings", href: "/settings/", show: leads },
];

export function settingsFor(user: PortalUser): Omit<NavItem, "icon">[] {
  return SETTINGS.filter((i) => i.show(user));
}

/** The sections and items this user can see. */
export function navFor(user: PortalUser): NavSection[] {
  return NAV.map((s) => ({
    ...s,
    items: s.items.filter((i) => i.show(user)),
  })).filter((s) => s.items.length > 0);
}
