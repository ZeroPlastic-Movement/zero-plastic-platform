import Joi, { ObjectSchema } from 'joi';

const TIERS = ['ROOKIE', 'CONTRIBUTOR', 'HERO', 'CHAMPION'];
const STATUSES = ['ACTIVE', 'SUSPENDED', 'BANNED'];

const phone = Joi.string().pattern(/^\+?[1-9]\d{7,14}$/).messages({
  'string.pattern.base': 'Enter a mobile number with country code, e.g. +94771234567',
});

export const updateProfileSchema: ObjectSchema = Joi.object({
  name: Joi.string().trim().min(1).max(120),
  bio: Joi.string().trim().max(1000).allow(''),
  imageUrl: Joi.string().uri().max(2048),
  phone,
}).min(1);

export const completeDetailsSchema: ObjectSchema = Joi.object({
  name: Joi.string().trim().min(2).max(120).required(),
  phone: phone.required(),
  birthday: Joi.date().iso().less('now').greater('1900-01-01').required(),
  imageUrl: Joi.string().uri().max(2048),
});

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
  folder: Joi.string().valid('profile-photos', 'project-photos', 'project-flyers').required(),
  contentType: Joi.string().required(),
  sizeBytes: Joi.number().integer().min(1).required(),
});

// ---- web portal ----
const portalPassword = Joi.string().min(10).max(72).messages({
  'string.min': 'Password must be at least 10 characters',
});

const portalRole = Joi.object({
  scope: Joi.string().valid('NATIONAL', 'DISTRICT', 'CLUB').required(),
  scopeId: Joi.string().uuid().allow(null),
  title: Joi.string().trim().max(80).allow('', null),
  isClubAdmin: Joi.boolean(),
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
const clubType = Joi.string().valid('DISTRICT', 'UNIVERSITY');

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
  districtId: uuid,
}).min(1);

export const deactivateClubSchema: ObjectSchema = Joi.object({
  volunteers: Joi.string().valid('KEEP', 'MOVE', 'LET_PICK').default('KEEP'),
  moveToClubId: uuid.when('volunteers', { is: 'MOVE', then: Joi.required(), otherwise: Joi.forbidden() }),
});

export const deleteClubSchema: ObjectSchema = Joi.object({
  confirmName: Joi.string().required(),
});

export const listClubVolunteersQuerySchema: ObjectSchema = Joi.object({
  status: Joi.string().valid('PENDING', 'ACTIVE', 'SUSPENDED', 'REJECTED', 'REMOVED', 'LEFT'),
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

export const updateLeaderSchema: ObjectSchema = Joi.object({
  title: leaderTitle,
});
