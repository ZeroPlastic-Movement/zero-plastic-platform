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
  isSuperAdmin: Joi.boolean().default(false),
  roles: Joi.array().items(portalRole).max(20).default([]),
});

export const portalUpdateUserSchema: ObjectSchema = Joi.object({
  name: Joi.string().trim().min(2).max(120),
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
