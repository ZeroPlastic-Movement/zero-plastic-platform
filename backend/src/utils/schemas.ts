import Joi, { ObjectSchema } from 'joi';
import { cleanText } from './cleanText';
import { canDraw } from './nameLetters';

const TIERS = ['ROOKIE', 'CONTRIBUTOR', 'HERO', 'CHAMPION'];
const STATUSES = ['ACTIVE', 'SUSPENDED', 'BANNED'];

// Any country. The service checks the number properly and saves it as +<country><number>.
const phone = Joi.string().trim().pattern(/^\+?[0-9 ()-]{6,25}$/).messages({
  'string.pattern.base': 'Enter a valid mobile number',
});
const phoneCountry = Joi.string().trim().uppercase().length(2).default('LK');
const tags = Joi.array().items(Joi.string().trim().allow('').max(60)).max(30);

const printableName = (value: string, helpers: Joi.CustomHelpers) =>
  canDraw(value) ? value : helpers.message({ custom: 'Write the name for your certificate in English, Sinhala or Tamil letters, without emoji.' });

const volunteerType = Joi.string().valid('SCHOOL_STUDENT', 'UNIVERSITY_STUDENT', 'PROFESSIONAL', 'CORPORATE', 'OTHER');
const companyName = Joi.string().trim().min(2).max(120).when('volunteerType', { is: 'CORPORATE', then: Joi.required() });

export const updateProfileSchema: ObjectSchema = Joi.object({
  name: Joi.string().trim().min(2).max(120).custom(cleanText),
  // The name on the certificate; empty or null goes back to the profile name.
  certificateName: Joi.string().trim().replace(/\s+/g, ' ').min(2).max(80).custom(cleanText).custom(printableName).allow(null, ''),
  bio: Joi.string().trim().max(1000).allow('').custom(cleanText),
  imageUrl: Joi.string().uri().max(2048),
  phone,
  phoneCountry: Joi.string().trim().uppercase().length(2),
  volunteerType,
  companyName,
  skills: tags,
  interests: tags,
  // Interest university (non-students only); null removes it.
  interestClubId: Joi.string().uuid().allow(null),
}).min(1);

export const completeDetailsSchema: ObjectSchema = Joi.object({
  name: Joi.string().trim().min(2).max(120).custom(cleanText).required(),
  volunteerType,
  companyName,
  phone: phone.required(),
  phoneCountry,
  skills: tags,
  interests: tags,
  // Interest university (non-students only); null removes it.
  interestClubId: Joi.string().uuid().allow(null),
  birthday: Joi.date().iso().less('now').greater('1900-01-01').required(),
  imageUrl: Joi.string().uri().max(2048),
  inviteCode: Joi.string().trim().uppercase().alphanum().min(6).max(12),
});

/** The level the share pop-up was shown for. */
export const shareSeenSchema: ObjectSchema = Joi.object({
  level: Joi.string().trim().max(40).required(),
});

export const inviteCodeSchema: ObjectSchema = Joi.object({
  code: Joi.string().trim().uppercase().alphanum().min(6).max(12).required(),
});

export const leaderboardQuerySchema: ObjectSchema = Joi.object({
  year: Joi.number().integer().min(2024).max(2100),
});

export const myProjectsQuerySchema: ObjectSchema = Joi.object({
  when: Joi.string().valid('UPCOMING', 'PAST', 'ALL').default('ALL'),
});

/** Which clubs a portal list covers: the active ones, or all the others. Left out: every club. */
const clubSide = Joi.string().valid('active', 'pending');

export const listUsersQuerySchema: ObjectSchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  pageSize: Joi.number().integer().min(1).max(100).default(20),
  status: Joi.string().valid(...STATUSES),
  tier: Joi.string().valid(...TIERS),
});

export const searchUsersQuerySchema: ObjectSchema = Joi.object({
  q: Joi.string().trim().min(1).max(200).required(),
  page: Joi.number().integer().min(1).default(1),
  pageSize: Joi.number().integer().min(1).max(100).default(20),
});

export const updateTierSchema: ObjectSchema = Joi.object({
  tier: Joi.string()
    .valid(...TIERS)
    .required(),
});

export const uploadUrlSchema: ObjectSchema = Joi.object({
  folder: Joi.string().valid('profile-photos', 'project-photos', 'project-flyers', 'gem-photos', 'founder-inbox').required(),
  contentType: Joi.string().required(),
  sizeBytes: Joi.number().integer().min(1).required(),
});

// ---- web portal ----
const portalPassword = Joi.string().min(10).max(72).messages({
  'string.min': 'Password must be at least 10 characters',
});

const portalRole = Joi.object({
  scope: Joi.string().valid('NATIONAL', 'DISTRICT', 'CLUB', 'PROJECT', 'SOCIAL_MEDIA').required(),
  scopeId: Joi.string().uuid().allow(null),
  title: Joi.string().trim().max(80).allow('', null),
  isClubAdmin: Joi.boolean(),
  isCoordinator: Joi.boolean(),
  isAdvisor: Joi.boolean(),
});

export const portalLoginSchema: ObjectSchema = Joi.object({
  email: Joi.string().trim().lowercase().email().required(),
  password: Joi.string().max(200).required(),
});

export const portalForgotPasswordSchema: ObjectSchema = Joi.object({
  email: Joi.string().trim().lowercase().email().required(),
});

export const portalSetPasswordSchema: ObjectSchema = Joi.object({
  token: Joi.string().max(200).required(),
  password: portalPassword.required(),
});

export const portalCreateUserSchema: ObjectSchema = Joi.object({
  email: Joi.string().trim().lowercase().email().max(254).required(),
  name: Joi.string().trim().min(2).max(120).required(),
  phone: Joi.string().trim().max(30),
  isSuperAdmin: Joi.boolean().default(false),
  roles: Joi.array().items(portalRole).max(20).default([]),
});

export const portalUpdateUserSchema: ObjectSchema = Joi.object({
  name: Joi.string().trim().min(2).max(120),
  phone: Joi.string().trim().max(30).allow(''),
  status: Joi.string().valid('ACTIVE', 'DISABLED'),
  isSuperAdmin: Joi.boolean(),
}).min(1);

export const portalSetRolesSchema: ObjectSchema = Joi.object({
  roles: Joi.array().items(portalRole).max(20).required(),
});

export const portalListUsersQuerySchema: ObjectSchema = Joi.object({
  status: Joi.string().valid('ACTIVE', 'DISABLED'),
  q: Joi.string().trim().max(200),
});

// ---- districts, clubs, membership ----
const uuid = Joi.string().uuid();
const optionalText = (max: number) => Joi.string().trim().max(max).allow('');
const clubType = Joi.string().valid('DISTRICT', 'UNIVERSITY', 'SCHOOL');

export const listClubsQuerySchema: ObjectSchema = Joi.object({
  type: clubType,
  districtId: uuid,
  q: Joi.string().trim().max(100),
});

export const joinClubSchema: ObjectSchema = Joi.object({
  faculty: Joi.string().trim().max(120),
  studyYear: Joi.number().integer().min(1).max(10),
  universityEmail: Joi.string().trim().lowercase().email().max(254),
});

/** A school student's school that has no club yet. */
export const suggestSchoolSchema: ObjectSchema = Joi.object({
  name: Joi.string().trim().min(3).max(120).custom(cleanText).required(),
  districtId: uuid.required(),
});

export const createSchoolClubSchema: ObjectSchema = Joi.object({
  name: Joi.string().trim().min(3).max(120).required(),
  districtId: uuid.required(),
});

export const useSchoolClubSchema: ObjectSchema = Joi.object({ clubId: uuid.required() });

export const createDistrictSchema: ObjectSchema = Joi.object({
  name: Joi.string().trim().min(2).max(80).required(),
});

export const updateDistrictSchema: ObjectSchema = Joi.object({
  name: Joi.string().trim().min(2).max(80),
  about: optionalText(2000),
  coverUrl: Joi.string().uri().max(2048),
  contactEmail: Joi.string().trim().lowercase().email().max(254),
  contactPhone: optionalText(30),
}).min(1);

export const portalListClubsQuerySchema: ObjectSchema = Joi.object({
  districtId: uuid,
  status: Joi.string().valid('ACTIVE', 'DEACTIVATED'),
  type: clubType,
  q: Joi.string().trim().max(100),
});

export const createClubSchema: ObjectSchema = Joi.object({
  districtId: uuid.required(),
  type: clubType.required(),
  name: Joi.string().trim().min(1).max(120).required(),
  university: Joi.string().trim().max(160),
  about: optionalText(2000),
  contactEmail: Joi.string().trim().lowercase().email().max(254),
  contactPhone: optionalText(30),
});

// Design: club name and contact email are required, so they can't be cleared.
export const updateClubSchema: ObjectSchema = Joi.object({
  name: Joi.string().trim().min(1).max(120),
  about: optionalText(2000),
  coverUrl: Joi.string().uri().max(2048),
  logoUrl: Joi.string().uri().max(2048),
  contactEmail: Joi.string().trim().lowercase().email().max(254),
  contactPhone: optionalText(30),
  type: clubType,
  university: Joi.string().trim().max(160),
  // University email domains for student verification (District Director and above).
  emailDomains: Joi.array().items(Joi.string().trim().max(253)).max(10),
  districtId: uuid,
}).min(1);

export const clubsShownInAppSchema: ObjectSchema = Joi.object({
  clubIds: Joi.array().items(uuid.required()).min(1).max(500).required(),
  shown: Joi.boolean().required(),
});

export const clubsPerformingSchema: ObjectSchema = Joi.object({
  clubIds: Joi.array().items(uuid.required()).min(1).max(500).required(),
  performing: Joi.boolean().required(),
});

/** Numbers above the all-clubs Volunteers list. */
export const allVolunteersSummaryQuerySchema: ObjectSchema = Joi.object({
  clubs: clubSide,
});

export const deactivateClubSchema: ObjectSchema = Joi.object({
  volunteers: Joi.string().valid('KEEP', 'MOVE', 'LET_PICK').default('KEEP'),
  moveToClubId: uuid.when('volunteers', { is: 'MOVE', then: Joi.required(), otherwise: Joi.forbidden() }),
});

export const deleteClubSchema: ObjectSchema = Joi.object({
  confirmName: Joi.string().required(),
});

export const listClubVolunteersQuerySchema: ObjectSchema = Joi.object({
  verified: Joi.boolean(),
  status: Joi.string().valid('PENDING', 'ACTIVE', 'SUSPENDED', 'REJECTED', 'REMOVED', 'LEFT'),
  // University chapters: filter by student profile verification.
  verify: Joi.string().valid('NOT_VERIFIED', 'WAITING', 'VERIFIED', 'REJECTED'),
  q: Joi.string().trim().max(100),
  page: Joi.number().integer().min(1).default(1),
  pageSize: Joi.number().integer().min(1).max(100).default(25),
});

export const listAllVolunteersQuerySchema: ObjectSchema = Joi.object({
  verified: Joi.boolean(),
  clubs: clubSide,
  // From NO_CLUB on: signed up but not in a club (national team only).
  status: Joi.string().valid('PENDING', 'ACTIVE', 'SUSPENDED', 'REJECTED', 'REMOVED', 'LEFT', 'NO_CLUB', 'INDEPENDENT', 'SCHOOL_REQUESTED', 'STILL_CHOOSING', 'NO_CLUB_SUSPENDED'),
  q: Joi.string().trim().max(100),
  page: Joi.number().integer().min(1).default(1),
  pageSize: Joi.number().integer().min(1).max(100).default(25),
});

export const rejectRequestSchema: ObjectSchema = Joi.object({
  reason: Joi.string().trim().min(2).max(500).required(),
});

export const optionalReasonSchema: ObjectSchema = Joi.object({
  reason: Joi.string().trim().max(500),
});

export const moveVolunteerSchema: ObjectSchema = Joi.object({
  toClubId: uuid.required(),
});

const leaderTitle = Joi.string().trim().min(2).max(60).required();

export const addLeaderSchema: ObjectSchema = Joi.object({
  email: Joi.string().trim().email().max(254).required(),
  title: leaderTitle,
});

export const appointLeaderSchema: ObjectSchema = Joi.object({
  role: Joi.string().valid('COORDINATOR', 'ADVISOR').required(),
  email: Joi.string().trim().lowercase().email().max(254).required(),
  // Needed only when the email has no portal account yet.
  name: Joi.string().trim().min(2).max(120),
  phone: Joi.string().trim().max(30).allow(''),
});

export const appointeesQuerySchema: ObjectSchema = Joi.object({
  q: Joi.string().trim().min(2).max(120).required(),
});

export const updateLeaderSchema: ObjectSchema = Joi.object({
  title: leaderTitle,
});

// ---- projects ----
const url = Joi.string().uri({ scheme: ['https', 'http'] }).max(2048);
const projectFormat = Joi.string().valid('IN_PERSON', 'ONLINE');

// Drafts can be saved half-filled, so every field is optional here.
// What a project needs before it can be sent for review is checked by the service.
const projectFields = {
  title: Joi.string().trim().min(1).max(120),
  coverUrl: url,
  description: Joi.string().trim().max(5000),
  format: projectFormat,
  sdgGoals: Joi.array().items(Joi.number().integer().min(1).max(17)).unique().max(17),
  startAt: Joi.date().iso(),
  durationMinutes: Joi.number().integer().min(15).max(24 * 60),
  locationName: Joi.string().trim().max(300),
  latitude: Joi.number().min(-90).max(90),
  longitude: Joi.number().min(-180).max(180),
  checkInRadiusM: Joi.number().integer(),
  // Trail projects: check out at a different finish point.
  separateCheckOut: Joi.boolean(),
  checkOutLocationName: Joi.string().trim().max(300).allow('', null),
  checkOutLatitude: Joi.number().min(-90).max(90).allow(null),
  checkOutLongitude: Joi.number().min(-180).max(180).allow(null),
  checkOutRadiusM: Joi.number().integer().allow(null),
  meetingUrl: url,
  expectedParticipants: Joi.number().integer().min(1).max(100000),
  causes: tags,
  skillsNeeded: tags,
  maxVolunteers: Joi.number().integer().min(1).max(100000).allow(null),
  familyFriendly: Joi.boolean(),
  transportProvided: Joi.boolean(),
  transportNote: Joi.string().trim().max(300).allow('', null),
  rsvpQuestion: Joi.string().trim().max(200).allow('', null),
  lastSavedStep: Joi.number().integer().min(1).max(4),
  suggestedPoints: Joi.number().integer().min(1).max(10000).allow(null),
  // National projects, super admin only (projectService.checkExtraMarks).
  extraMarks: Joi.number().integer().min(0).max(1000),
  sites: Joi.array()
    .items(
      Joi.object({
        name: Joi.string().trim().min(1).max(200).required(),
        latitude: Joi.number().min(-90).max(90).required(),
        longitude: Joi.number().min(-180).max(180).required(),
        checkInRadiusM: Joi.number().integer().required(),
      }),
    )
    .max(20),
  documents: Joi.array()
    .items(Joi.object({ fileName: Joi.string().trim().min(1).max(200).required(), url: url.required() }))
    .max(10),
};

export const createProjectSchema: ObjectSchema = Joi.object({ clubId: uuid.required(), ...projectFields });
// Optional: District Directors who help with a national project on the ground.
const districtIds = Joi.array().items(uuid).unique().max(50);
export const createNationalProjectSchema: ObjectSchema = Joi.object({ districtIds: districtIds.default([]), ...projectFields });
export const projectDistrictsSchema: ObjectSchema = Joi.object({ districtIds: districtIds.required() });
export const updateProjectSchema: ObjectSchema = Joi.object({
  ...projectFields,
  // Super admin, on a project that was already sent: take away its short-notice deduction.
  clearShortNotice: Joi.boolean(),
}).min(1);

const fixedPoints = Joi.number().integer().min(1).max(10000).allow(null);
export const approveProjectSchema: ObjectSchema = Joi.object({ fixedPoints });
export const projectPointsSchema: ObjectSchema = Joi.object({ fixedPoints: fixedPoints.required() });

export const rejectProjectSchema: ObjectSchema = Joi.object({
  reason: Joi.string().valid('BRAND_NOT_ALLOWED', 'MISSING_DETAILS', 'DATE_OR_LOCATION', 'OTHER').required(),
  note: Joi.string().trim().min(2).max(1000).required(),
});

// Suspend a fake or unethical project, or lift a suspension: a reason is always required.
export const suspensionSchema: ObjectSchema = Joi.object({
  reason: Joi.string().trim().min(10).max(1000).required(),
});

export const cancelProjectSchema: ObjectSchema = Joi.object({
  reason: Joi.string().valid('WEATHER', 'LOCATION_NOT_AVAILABLE', 'NOT_ENOUGH_VOLUNTEERS', 'OTHER').required(),
  note: Joi.string().trim().min(2).max(1000).required(),
});

export const scheduleChangeSchema: ObjectSchema = Joi.object({
  startAt: Joi.date().iso(),
  durationMinutes: Joi.number().integer().min(15).max(24 * 60),
  locationName: Joi.string().trim().min(2).max(200),
  latitude: Joi.number().min(-90).max(90),
  longitude: Joi.number().min(-180).max(180),
  meetingUrl: Joi.string().trim().uri({ scheme: ['https', 'http'] }),
  note: Joi.string().trim().max(500).allow(''),
})
  .and('latitude', 'longitude')
  .or('startAt', 'durationMinutes', 'locationName', 'latitude', 'meetingUrl');

export const rsvpClosedSchema: ObjectSchema = Joi.object({ closed: Joi.boolean().required() });

export const portalListProjectsQuerySchema: ObjectSchema = Joi.object({
  clubs: clubSide,
  tab: Joi.string().valid('ALL', 'UPCOMING', 'LIVE', 'PAST', 'DRAFTS', 'WAITING').default('ALL'),
  clubId: uuid,
  districtId: uuid,
  national: Joi.boolean(),
  format: projectFormat,
  q: Joi.string().trim().max(100),
  month: Joi.string().pattern(/^\d{4}-(0[1-9]|1[0-2])$/),
  page: Joi.number().integer().min(1).default(1),
  pageSize: Joi.number().integer().min(1).max(100).default(25),
});

export const listProjectsQuerySchema: ObjectSchema = Joi.object({
  when: Joi.string().valid('UPCOMING', 'PAST').default('UPCOMING'),
  where: Joi.string().valid('MY_CLUB', 'INTEREST', 'DISTRICT', 'ALL').default('MY_CLUB'),
  districtId: uuid,
  from: Joi.date().iso(),
  to: Joi.date().iso(),
  format: projectFormat,
  q: Joi.string().trim().max(100),
});

// ---------- RSVP and event day ----------

// Saying "going" asks a few short questions first (see participationService.rsvpQuestions).
export const rsvpSchema: ObjectSchema = Joi.object({
  status: Joi.string().valid('GOING', 'CANT_GO').required(),
  cantGoReason: Joi.string().trim().max(500).allow(''),
  answers: Joi.when('status', {
    is: 'GOING',
    then: Joi.object({
      transport: Joi.string().valid('OWN', 'PUBLIC', 'NEED_RIDE'),
      guests: Joi.number().integer().min(0).max(5).default(0),
      agreeGuidelines: Joi.boolean().valid(true).required().messages({ 'any.only': 'Please agree to the safety guidelines' }),
      custom: Joi.string().trim().max(500).allow(''),
    }).required(),
    otherwise: Joi.forbidden(),
  }),
});

export const discoverQuerySchema: ObjectSchema = Joi.object({
  lat: Joi.number().min(-90).max(90),
  lng: Joi.number().min(-180).max(180),
  radiusKm: Joi.number().min(1).max(500).default(25),
  weekend: Joi.boolean(),
  districtId: uuid,
  clubId: uuid,
  cause: Joi.string().trim().max(60),
  skill: Joi.string().trim().max(60),
  matchMySkills: Joi.boolean(),
  format: projectFormat,
  duration: Joi.string().valid('SHORT', 'HALF_DAY', 'FULL_DAY'),
  hasSpots: Joi.boolean(),
  familyFriendly: Joi.boolean(),
  transport: Joi.boolean(),
  q: Joi.string().trim().max(100),
}).and('lat', 'lng');

export const checkInSchema: ObjectSchema = Joi.object({
  latitude: Joi.number().min(-90).max(90).required(),
  longitude: Joi.number().min(-180).max(180).required(),
});

// Where the Volunteer is: needed only on trail projects (check out at the finish point).
export const checkOutSchema: ObjectSchema = Joi.object({
  confirmEarly: Joi.boolean().default(false),
  latitude: Joi.number().min(-90).max(90),
  longitude: Joi.number().min(-180).max(180),
}).and('latitude', 'longitude');

// ---------- reports ----------

const optionalCount = Joi.number().integer().min(0).max(10_000_000).allow(null);
const link = Joi.string().trim().max(500);

export const reportFieldsSchema: ObjectSchema = Joi.object({
  plasticKg: Joi.number().min(0).max(1_000_000).precision(2).allow(null),
  bags: optionalCount,
  wasteSentTo: Joi.string().trim().max(200).allow('', null),
  spending: Joi.array()
    .max(30)
    .items(
      Joi.object({
        party: Joi.string().trim().max(200).required(),
        amount: Joi.number().min(0).max(1_000_000_000).required(),
        gave: Joi.string().trim().max(200).allow(''),
      }),
    ),
  budgetFileUrl: Joi.string().uri().max(1000).allow(null),
  budgetFileName: Joi.string().trim().max(255).allow(null),
  peopleReached: optionalCount,
  links: Joi.object({
    social: Joi.array().max(10).items(link),
    blog: Joi.array().max(10).items(link),
    press: Joi.array().max(10).items(link),
  }),
  photoUrls: Joi.array().max(10).items(Joi.string().uri().max(1000)),
  highlights: Joi.string().trim().max(5000).allow('', null),
  problems: Joi.string().trim().max(5000).allow('', null),
}).min(1);

export const fixAttendanceSchema: ObjectSchema = Joi.object({
  status: Joi.string().valid('ATTENDED', 'LEFT_EARLY', 'NO_SHOW').required(),
  minutes: Joi.number().integer().min(0).max(24 * 60),
  reason: Joi.string().trim().min(3).max(500).required(),
});

export const highlightSchema: ObjectSchema = Joi.object({ highlighted: Joi.boolean().required() });

// Stars and committee ratings (projects under the newer marks rules; older ones send nothing).
const oneToFive = Joi.number().integer().min(1).max(5);
const committeeRatings = Joi.array().items(Joi.object({ userId: uuid.required(), rating: oneToFive.required() })).unique('userId').max(200);
export const approveReportSchema: ObjectSchema = Joi.object({ stars: oneToFive, ratings: committeeRatings });
export const marksDraftSchema: ObjectSchema = Joi.object({ stars: oneToFive.allow(null), ratings: committeeRatings.default([]) });
export const correctMarksSchema: ObjectSchema = Joi.object({
  stars: oneToFive.required(),
  ratings: committeeRatings.required(),
  reason: Joi.string().trim().min(10).max(500).required(),
});

export const sendBackSchema: ObjectSchema = Joi.object({
  comments: Joi.array()
    .min(1)
    .max(40)
    .items(
      Joi.object({
        section: Joi.string().valid('ATTENDANCE', 'WASTE', 'SPENDING', 'AWARENESS', 'LINKS', 'PHOTOS', 'SUMMARY', 'FEEDBACK').required(),
        body: Joi.string().trim().min(1).max(2000).required(),
      }),
    )
    .required(),
  note: Joi.string().trim().max(2000).allow(''),
});

export const listReportsQuerySchema: ObjectSchema = Joi.object({
  clubs: clubSide,
  clubId: uuid,
  status: Joi.string().valid('DUE', 'OVERDUE', 'WAITING_FOR_REVIEW', 'NEEDS_CHANGES', 'APPROVED'),
  q: Joi.string().trim().max(100).allow(''),
  page: Joi.number().integer().min(1).default(1),
  pageSize: Joi.number().integer().min(1).max(100).default(25),
});

// Post-event survey. rating = overall experience; comment = suggestions.
const score = Joi.number().integer().min(1).max(5);
export const feedbackSchema: ObjectSchema = Joi.object({
  rating: score.required(),
  organisation: score.required(),
  safety: score.required(),
  leadership: score.required(),
  volunteerAgain: Joi.string().valid('YES', 'MAYBE', 'NO').required(),
  comment: Joi.string().trim().max(1000).allow(''),
});

// ---- gems (Kindness Quest) ----
export const gemClaimSchema: ObjectSchema = Joi.object({
  // A gem activity from GET /gems/activities; left out = "Other act of kindness".
  activityId: uuid,
  title: Joi.string().trim().min(1).max(120).required(),
  description: Joi.string().trim().min(1).max(2000).required(),
  happenedOn: Joi.date().iso().required(),
  locationName: Joi.string().trim().max(200).allow('', null),
  latitude: Joi.number().min(-90).max(90).allow(null),
  longitude: Joi.number().min(-180).max(180).allow(null),
  photoUrls: Joi.array().min(1).max(10).items(Joi.string().uri({ scheme: ['https', 'http'] })).required(),
  resubmitOf: uuid,
});

export const myGemsQuerySchema: ObjectSchema = Joi.object({
  status: Joi.string().valid('WAITING', 'APPROVED', 'REJECTED'),
});

export const clubGemsQuerySchema: ObjectSchema = Joi.object({
  q: Joi.string().trim().max(100).allow(''),
  activity: Joi.string().valid('COLLECTING', 'QUIET', 'STOPPED', 'NONE'),
  page: Joi.number().integer().min(1).default(1),
  pageSize: Joi.number().integer().min(1).max(100).default(25),
});

export const approveGemSchema: ObjectSchema = Joi.object({
  // Left out = the activity's full value.
  gems: Joi.number().integer().min(1).max(1000),
});

export const gemActivitySchema: ObjectSchema = Joi.object({
  name: Joi.string().trim().min(1).max(120),
  description: Joi.string().trim().max(500).allow('', null),
  gems: Joi.number().integer().min(0).max(1000),
  compulsory: Joi.boolean(),
  sortOrder: Joi.number().integer().min(0).max(1000),
});

export const archiveGemActivitySchema: ObjectSchema = Joi.object({
  archived: Joi.boolean().required(),
});

export const rejectGemSchema: ObjectSchema = Joi.object({
  reason: Joi.string().valid('PHOTOS_DONT_SHOW_ACT', 'ALREADY_CLAIMED', 'NOT_KINDNESS', 'OTHER').required(),
  note: Joi.string().trim().max(500).allow(''),
});

export const editGemsSchema: ObjectSchema = Joi.object({
  gems: Joi.number().integer().min(1).max(1000).required(),
  reason: Joi.string().trim().min(1).max(500).required(),
});

// ---------- notifications ----------

export const portalNotificationsQuerySchema: ObjectSchema = Joi.object({
  filter: Joi.string().valid('all', 'action').default('all'),
  before: Joi.date().iso(),
});

export const myNotificationsQuerySchema: ObjectSchema = Joi.object({
  before: Joi.date().iso(),
});

export const notificationChannelSchema: ObjectSchema = Joi.object({
  channel: Joi.string().valid('IN_APP', 'EMAIL').required(),
});

export const alertSwitchSchema: ObjectSchema = Joi.object({
  type: Joi.string().trim().max(40).required(),
  on: Joi.boolean().required(),
});

export const pushTokenSchema: ObjectSchema = Joi.object({
  token: Joi.string().trim().min(10).max(4096).required(),
  platform: Joi.string().valid('ios', 'android').required(),
});

export const deletePushTokenSchema: ObjectSchema = Joi.object({
  token: Joi.string().trim().min(10).max(4096).required(),
});

// ---------- dashboards ----------

export const dashboardQuerySchema: ObjectSchema = Joi.object({
  clubs: clubSide,
  month: Joi.string().pattern(/^\d{4}-(0[1-9]|1[0-2])$/),
  districtId: uuid,
});

export const exportReportsQuerySchema: ObjectSchema = Joi.object({
  clubs: clubSide,
  clubId: uuid,
  status: Joi.string().valid('DUE', 'OVERDUE', 'WAITING_FOR_REVIEW', 'NEEDS_CHANGES', 'APPROVED'),
  q: Joi.string().trim().max(100).allow(''),
});

// ---------- chapter messages ----------

export const clubMessageSchema: ObjectSchema = Joi.object({
  title: Joi.string().trim().min(1).max(80).required(),
  body: Joi.string().trim().min(1).max(1000).required(),
  audience: Joi.string().valid('ALL', 'GOING').required(),
  projectId: uuid.allow(null).when('audience', { is: 'GOING', then: Joi.required() }),
  push: Joi.boolean().default(false),
});

export const movementMessageSchema: ObjectSchema = Joi.object({
  id: uuid.required(),
  title: Joi.string().trim().min(1).max(80).required(),
  body: Joi.string().trim().min(1).max(1000).required(),
});

export const messageAudienceQuerySchema: ObjectSchema = Joi.object({
  audience: Joi.string().valid('ALL', 'GOING').required(),
  projectId: uuid,
});

export const rejectMessageSchema: ObjectSchema = Joi.object({
  reason: Joi.string().trim().min(1).max(500).required(),
});

// ---------- Exco / board and blacklist ----------

export const positionsQuerySchema: ObjectSchema = Joi.object({
  term: Joi.number().integer().min(2020).max(2100),
});

export const appointPositionSchema: ObjectSchema = Joi.object({
  userId: uuid.required(),
  term: Joi.number().integer().min(2020).max(2100).required(),
  kind: Joi.string().valid('EXCO', 'BOARD').required(),
  title: Joi.string().trim().min(2).max(60).required(),
  sortOrder: Joi.number().integer().min(0).max(999),
});

export const updatePositionSchema: ObjectSchema = Joi.object({
  title: Joi.string().trim().min(2).max(60),
  kind: Joi.string().valid('EXCO', 'BOARD'),
  sortOrder: Joi.number().integer().min(0).max(999),
}).min(1);

export const positionStatusSchema: ObjectSchema = Joi.object({
  status: Joi.string().valid('ACTIVE', 'SUSPENDED', 'REMOVED').required(),
  reason: Joi.string().trim().max(300).when('status', { is: 'ACTIVE', then: Joi.optional(), otherwise: Joi.required() }),
});

export const blacklistSchema: ObjectSchema = Joi.object({
  reason: Joi.string().trim().min(3).max(500).required(),
});

// ---------- project committee and manual points ----------

const contactPhone = Joi.string().trim().pattern(/^\+?[0-9 ()-]{7,20}$/).message('Enter a valid phone number');

export const committeeRoleSchema: ObjectSchema = Joi.object({
  userId: uuid.required(),
  title: Joi.string().trim().min(2).max(60).required(),
  contactPhone: contactPhone.allow('', null),
});

export const updateCommitteeRoleSchema: ObjectSchema = Joi.object({
  title: Joi.string().trim().min(2).max(60),
  contactPhone: contactPhone.allow('', null),
}).min(1);

export const bonusPointsSchema: ObjectSchema = Joi.object({
  userId: uuid.required(),
  points: Joi.number().integer().min(1).max(100000).required(),
  reason: Joi.string().trim().min(3).max(300).required(),
  // What the points are for: one of the chapter's projects, or its name and date typed by hand.
  projectId: uuid.allow(null),
  projectName: Joi.string().trim().min(3).max(160).when('projectId', { is: uuid.required(), then: Joi.forbidden(), otherwise: Joi.required() }).messages({
    'any.required': 'Enter the project name.',
  }),
  projectDate: Joi.date().iso().max('now').when('projectId', { is: uuid.required(), then: Joi.forbidden(), otherwise: Joi.required() }).messages({
    'any.required': 'Enter the project date.',
    'date.max': 'The project date can’t be in the future.',
  }),
});

// ---------- old app history ----------

const oldId = Joi.number().integer().min(1).max(2147483647);
const clock = Joi.string().pattern(/^\d{4}-\d{2}-\d{2}( \d{2}:\d{2}:\d{2})?$/).allow(null);
const short = Joi.string().max(500).allow('', null);
const mark = Joi.number().min(-100000).max(1000000).allow(null);

const oldPerson = Joi.object({ id: oldId.required(), firstName: short, lastName: short, email: Joi.string().max(300).allow('').required(), mobile: Joi.string().max(30).allow('').required(), countryCode: Joi.string().max(20).allow('').required(), organisation: short, district: short, createdAt: clock });

/** The records the portal reads out of the old app's database file. Unknown fields are refused, so no passwords can come along. */
export const oldAppDumpSchema: ObjectSchema = Joi.object({
  users: Joi.array().max(100000).required().items(
    oldPerson,
  ),
  projects: Joi.array().max(20000).required().items(
    Joi.object({ id: oldId.required(), name: short, marks: mark, startAt: clock, endAt: clock, place: short }),
  ),
  attendance: Joi.array().max(500000).required().items(
    Joi.object({ projectId: oldId.required(), userId: oldId.required(), state: Joi.valid(1, 2).required(), marks: mark, inAt: clock, outAt: clock }),
  ),
  handMarks: Joi.array().max(500000).required().items(
    Joi.object({ projectId: oldId.required(), userId: oldId.required(), marks: mark, note: short }),
  ),
});
export const oldAppLiveSchema: ObjectSchema = Joi.object({ live: Joi.boolean().required() });
export const oldAppRestoreSchema: ObjectSchema = Joi.object({ person: oldPerson.required(), reason: Joi.string().trim().min(3).max(300).required() });
export const oldAppInvitesSchema: ObjectSchema = Joi.object({ on: Joi.boolean().required() });
export const oldAppSearchSchema: ObjectSchema = Joi.object({ q: Joi.string().trim().min(3).max(100).required() });
const checkedHow = Joi.string().trim().min(3).max(500).required().messages({ 'any.required': 'Write how you checked that it is the same person.' });
export const oldAppLinkSchema: ObjectSchema = Joi.object({ oldId: oldId.required(), note: checkedHow });
export const joinAccountsSchema: ObjectSchema = Joi.object({ otherId: uuid.required(), keepId: uuid.required(), note: checkedHow });
export const joinSearchSchema: ObjectSchema = Joi.object({ q: Joi.string().trim().max(100).allow('') });
export const oldAppNotSameSchema: ObjectSchema = Joi.object({ oldId: oldId.required() });
export const oldAppUnlinkSchema: ObjectSchema = Joi.object({ oldId: oldId.required(), reason: Joi.string().trim().min(3).max(300).required() });
export const oldAppReasonSchema: ObjectSchema = Joi.object({ reason: Joi.string().trim().min(3).max(300).required() });
export const oldAppCorrectSchema: ObjectSchema = Joi.object({
  points: Joi.number().min(0).max(100000).precision(2).required(),
  reason: Joi.string().trim().min(3).max(300).required(),
});
export const oldAppNotJoinedSchema: ObjectSchema = Joi.object({
  q: Joi.string().trim().max(100).allow(''),
  projects: Joi.valid('with', 'any'),
  page: Joi.number().integer().min(1).max(10000),
  pageSize: Joi.number().integer().min(1).max(100),
});
export const oldAppProjectSchema: ObjectSchema = Joi.object({ counted: Joi.boolean().required(), reason: Joi.string().trim().min(3).max(300).required() });
export const oldAppAskSchema: ObjectSchema = Joi.object({
  email: Joi.string().trim().max(200).allow(''),
  mobile: Joi.string().trim().max(30).allow(''),
  note: Joi.string().trim().max(500).allow(''),
})
  .custom((v, helpers) => (v.email || v.mobile ? v : helpers.error('any.custom')))
  .messages({ 'any.custom': 'Enter the email or the mobile number you used in the old app.' });

export const rejectBonusSchema: ObjectSchema = Joi.object({
  reason: Joi.string().trim().min(3).max(300).required(),
});

// ---------- partners ----------

const partnerFields = {
  name: Joi.string().trim().min(2).max(160),
  address: Joi.string().trim().min(3).max(400),
  contactName: Joi.string().trim().min(2).max(120),
  email: Joi.string().trim().email({ tlds: { allow: false } }).max(200),
  phone: Joi.string().trim().pattern(/^\+?[0-9 ()-]{7,20}$/).message('Enter a valid phone number'),
  logoUrl: Joi.string().uri().max(2048).allow(null),
};

export const createPartnerSchema: ObjectSchema = Joi.object({
  ...partnerFields,
  name: partnerFields.name.required(),
  address: partnerFields.address.required(),
  contactName: partnerFields.contactName.required(),
  email: partnerFields.email.required(),
  phone: partnerFields.phone.required(),
  clubId: uuid,
  districtId: uuid,
}).xor('clubId', 'districtId');

export const updatePartnerSchema: ObjectSchema = Joi.object(partnerFields).min(1);

export const listPartnersQuerySchema: ObjectSchema = Joi.object({
  status: Joi.string().valid('PENDING', 'APPROVED', 'REJECTED'),
  q: Joi.string().trim().max(100).allow(''),
});

const contribution = {
  contributionType: Joi.string().valid('MONEY', 'IN_KIND', 'VENUE', 'MEDIA', 'OTHER').required(),
  contribution: Joi.string().trim().min(3).max(500).required(),
  contributionValue: Joi.number().integer().min(0).max(1000000000).allow(null),
};
export const projectPartnerSchema: ObjectSchema = Joi.object({ partnerId: uuid.required(), ...contribution });
export const projectPartnerEditSchema: ObjectSchema = Joi.object(contribution);

export const partnerRejectSchema: ObjectSchema = Joi.object({
  reason: Joi.string().trim().min(3).max(500).required(),
});

// ---------- Leader self-registration ----------

export const signupLinkSchema: ObjectSchema = Joi.object({
  label: Joi.string().trim().min(2).max(120).required(),
  expiresInDays: Joi.number().integer().min(1).max(90).default(14),
});

export const registrationSchema: ObjectSchema = Joi.object({
  token: Joi.string().trim().max(200).required(),
  email: Joi.string().trim().lowercase().email().max(254).required(),
  firstName: Joi.string().trim().min(1).max(80).required(),
  lastName: Joi.string().trim().min(1).max(80).required(),
  whatsapp: Joi.string().trim().min(7).max(30).required(),
  mobile: Joi.string().trim().min(7).max(30).required(),
  address: Joi.string().trim().min(5).max(300).required(),
  nicNumber: Joi.string().trim().min(5).max(20).required(),
  university: Joi.string().trim().max(160).allow('', null),
  studyStatus: Joi.string().valid('UNDERGRADUATE', 'GRADUATED', 'NOT_A_STUDENT').required(),
  workplace: Joi.string().trim().max(160).allow('', null),
});

export const tokenSchema: ObjectSchema = Joi.object({
  token: Joi.string().trim().max(200).required(),
});

export const registrationsQuerySchema: ObjectSchema = Joi.object({
  status: Joi.string().valid('PENDING', 'APPROVED', 'REJECTED'),
});

export const approveRegistrationSchema: ObjectSchema = Joi.object({
  as: Joi.string().valid('COORDINATOR', 'ADVISOR', 'DISTRICT_DIRECTOR', 'PRESIDENT', 'SOCIAL_MEDIA_MANAGER').required(),
  clubIds: Joi.array().items(Joi.string().uuid()).max(60).default([]),
  districtIds: Joi.array().items(Joi.string().uuid()).max(25).default([]),
});

export const rejectRegistrationSchema: ObjectSchema = Joi.object({
  reason: Joi.string().trim().max(500).allow(''),
});

// ---------- Complaints and suggestions to the founder ----------

export const founderMessageSchema: ObjectSchema = Joi.object({
  kind: Joi.string().valid('COMPLAINT', 'SUGGESTION').required(),
  subject: Joi.string().trim().min(3).max(150).required(),
  body: Joi.string().trim().min(5).max(5000).required(),
  attachments: Joi.array()
    .items(
      Joi.object({
        key: Joi.string()
          .pattern(/^founder-inbox\/[0-9a-f-]{36}\.[a-z]{3,4}$/)
          .required()
          .messages({ 'string.pattern.base': 'Upload attachments to the founder-inbox folder first' }),
        name: Joi.string().trim().max(200).required(),
      }),
    )
    .max(5)
    .default([]),
});

export const founderInboxQuerySchema: ObjectSchema = Joi.object({
  status: Joi.string().valid('NEW', 'READ', 'CLOSED'),
  kind: Joi.string().valid('COMPLAINT', 'SUGGESTION'),
});

export const founderMessageUpdateSchema: ObjectSchema = Joi.object({
  status: Joi.string().valid('READ', 'CLOSED'),
  founderNote: Joi.string().trim().max(2000).allow(''),
}).min(1);

// ---- awards ----
export const letterRequestSchema: ObjectSchema = Joi.object({
  purpose: Joi.string().trim().min(3).max(200).required(),
  addressedTo: Joi.string().trim().max(200).allow(''),
  note: Joi.string().trim().max(1000).allow(''),
});

export const letterListQuerySchema: ObjectSchema = Joi.object({
  clubs: clubSide,
  clubId: uuid,
  status: Joi.string().valid('WAITING', 'APPROVED', 'REJECTED'),
});

export const approveLetterSchema: ObjectSchema = Joi.object({
  note: Joi.string().trim().max(1500).allow(''),
});

export const rejectLetterSchema: ObjectSchema = Joi.object({
  reason: Joi.string().trim().min(3).max(500).required(),
});

export const settingsSchema: ObjectSchema = Joi.object({
  values: Joi.object().pattern(Joi.string(), Joi.number().integer()).min(1).required(),
});

const monthKey = Joi.string().pattern(/^\d{4}-(0[1-9]|1[0-2])$/);
export const nominationSchema: ObjectSchema = Joi.object({
  nomineeId: uuid.required(),
  reason: Joi.string().trim().min(3).max(500).required(),
});
export const candidatesQuerySchema: ObjectSchema = Joi.object({ clubs: clubSide, districtId: uuid.required(), month: monthKey });
export const monthAwardsQuerySchema: ObjectSchema = Joi.object({ districtId: uuid, month: monthKey });
export const chapterMonthQuerySchema: ObjectSchema = Joi.object({ clubId: uuid.required(), month: monthKey });
export const chooseWinnerSchema: ObjectSchema = Joi.object({
  month: monthKey.required(),
  districtId: uuid.required(),
  userId: uuid.required(),
  note: Joi.string().trim().max(500).allow(''),
});

export const retentionQuerySchema = Joi.object({
  clubs: clubSide,
  clubId: Joi.string().uuid(),
  districtId: Joi.string().uuid(),
  segment: Joi.string().valid('ACTIVE', 'NEW', 'NEVER', 'INACTIVE_30', 'INACTIVE_60', 'INACTIVE_90', 'POTENTIAL_LEADER', 'FREQUENT_CANCELLER'),
}).oxor('clubId', 'districtId');

const rewardFields = {
  title: Joi.string().trim().min(2).max(120),
  description: Joi.string().trim().min(2).max(2000),
  howToUse: Joi.string().trim().max(1000).allow('', null),
  imageUrl: Joi.string().uri({ scheme: ['https'] }).max(500).allow('', null),
  partnerId: Joi.string().uuid().allow(null),
  gemCost: Joi.number().integer().min(1).max(100000),
  stock: Joi.number().integer().min(0).max(1000000).allow(null),
  perVolunteer: Joi.number().integer().min(1).max(100),
  validUntil: Joi.date().iso().allow(null),
  status: Joi.string().valid('ACTIVE', 'PAUSED', 'ARCHIVED'),
};
export const rewardCreateSchema = Joi.object(rewardFields).fork(['title', 'description', 'gemCost'], (x) => x.required());
export const rewardUpdateSchema = Joi.object(rewardFields).min(1);
export const redemptionsQuerySchema = Joi.object({
  code: Joi.string().trim().max(20),
  rewardId: Joi.string().uuid(),
  status: Joi.string().valid('ISSUED', 'USED', 'CANCELLED'),
});
export const cancelRedemptionSchema = Joi.object({ reason: Joi.string().trim().min(3).max(300).required() });

// Audit log (super admin): filters and paging.
export const auditQuerySchema = Joi.object({
  from: Joi.date().iso(),
  to: Joi.date().iso(),
  actorId: Joi.string().uuid(),
  actorType: Joi.string().valid('PORTAL', 'PUBLIC', 'SYSTEM'),
  clubId: Joi.string().uuid(),
  targetId: Joi.string().trim().max(100),
  action: Joi.string().trim().max(200),
  q: Joi.string().trim().max(100).allow(''),
  before: Joi.string().pattern(/^\d{1,19}$/),
  limit: Joi.number().integer().min(1).max(200),
});

// ---------- compulsory meetings (Saturday Exco, Sunday Coordinators) ----------

export const meetingsQuerySchema: ObjectSchema = Joi.object({
  clubs: clubSide,
  type: Joi.string().valid('EXCO', 'COORDINATORS'),
  // 'all': every district the person looks after, in one list.
  districtId: Joi.alternatives(uuid, Joi.string().valid('all')),
  term: Joi.number().integer().min(2020).max(2100),
});

export const excoAttendanceSchema: ObjectSchema = Joi.object({
  presentUserIds: Joi.array().items(uuid).max(100).unique().required(),
  representativeUserId: uuid.allow(null),
  excused: Joi.boolean(),
  note: Joi.string().trim().max(500).allow('', null),
});

export const coordinatorsAttendanceSchema: ObjectSchema = Joi.object({
  districtId: uuid.required(),
  entries: Joi.array()
    .items(
      Joi.object({
        portalUserId: uuid.required(),
        status: Joi.string().valid('PRESENT', 'ABSENT', 'EXCUSED').required(),
        note: Joi.string().trim().max(300).allow('', null),
      }),
    )
    .min(1)
    .max(200)
    .unique('portalUserId')
    .required(),
});

// ---------- verified student profiles ----------

const studentIdField = Joi.string().trim().min(2).max(40).pattern(/^[A-Za-z0-9/._ -]+$/).messages({
  'string.pattern.base': 'Use the student ID number as printed on your student card',
});

export const studentEmailSchema: ObjectSchema = Joi.object({
  email: Joi.string().trim().lowercase().email().max(254).required(),
});

export const studentEmailCodeSchema: ObjectSchema = Joi.object({
  code: Joi.string().trim().pattern(/^\d{6}$/).required(),
});

export const studentIdSchema: ObjectSchema = Joi.object({
  studentId: studentIdField.required(),
});

// Leaders mark any Volunteer verified with a comment (what they checked: photo, profile, ID card).
export const verifyStudentSchema: ObjectSchema = Joi.object({
  note: Joi.string().trim().min(2).max(500).required(),
  studentId: studentIdField,
});

// The head office verifies one Volunteer by hand: the comment says what they checked.
export const verifyVolunteerSchema: ObjectSchema = Joi.object({
  note: Joi.string().trim().min(3).max(500).required(),
});

// ---------- Volunteer Feed ----------

export const feedQuerySchema: ObjectSchema = Joi.object({
  offset: Joi.number().integer().min(0).max(100000).default(0),
  limit: Joi.number().integer().min(1).max(100).default(40),
});

export const feedSearchSchema: ObjectSchema = Joi.object({
  q: Joi.string().trim().min(1).max(80).required(),
});

export const feedSettingsSchema: ObjectSchema = Joi.object({
  show: Joi.boolean().required(),
});

export const feedThanksSchema: ObjectSchema = Joi.object({
  kind: Joi.string().valid('THANKS', 'WELL_DONE').default('THANKS'),
});

export const feedReportSchema: ObjectSchema = Joi.object({
  reason: Joi.string().trim().min(2).max(500).required(),
  block: Joi.boolean().default(false),
});

// Staff hide a Volunteer with a reason, or let them show again.
export const feedVisibilitySchema: ObjectSchema = Joi.object({
  show: Joi.boolean().required(),
  reason: Joi.string().trim().min(3).max(300).when('show', { is: false, then: Joi.required(), otherwise: Joi.forbidden() }),
});

// ---------- Publishing finished projects ----------

export const listPublishingQuerySchema: ObjectSchema = Joi.object({
  tab: Joi.string().valid('READY', 'PUBLISHED', 'NOT_PUBLISHING').default('READY'),
  clubs: clubSide,
  q: Joi.string().trim().max(100).allow(''),
  page: Joi.number().integer().min(1).default(1),
  pageSize: Joi.number().integer().min(1).max(100).default(25),
});

export const savePublishingSchema: ObjectSchema = Joi.object({
  brand: Joi.string().valid('ZEROPLASTIC', 'IMPACT_CENTER').required(),
  caption: Joi.string().trim().max(5000).allow('').required(),
  blogTitle: Joi.string().trim().max(200).allow('').required(),
  blogPost: Joi.string().trim().max(20000).allow('').required(),
  photoUrls: Joi.array().items(Joi.string().uri({ scheme: ['https', 'http'] }).max(1000)).max(10).required(),
});

export const publishSchema: ObjectSchema = Joi.object({
  channels: Joi.array().items(Joi.string().valid('FACEBOOK', 'LINKEDIN', 'INSTAGRAM', 'WEBSITE')).min(1).unique().required(),
});

export const notPublishingSchema: ObjectSchema = Joi.object({ notPublishing: Joi.boolean().required() });

export const checkPostSchema: ObjectSchema = Joi.object({ online: Joi.boolean().required() });
