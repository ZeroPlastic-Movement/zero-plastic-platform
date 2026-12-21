import Joi, { ObjectSchema } from 'joi';
import { Request, Response, NextFunction } from 'express';
import { BadRequestError, NotFoundError } from './errors';

const email = Joi.string().trim().lowercase().email().max(254);
const code = Joi.string().length(6).pattern(/^\d+$/);
export const password = Joi.string().min(10).max(72);

export const emailCodeRequestSchema: ObjectSchema = Joi.object({
  email: email.required(),
});

export const emailCodeVerifySchema: ObjectSchema = Joi.object({
  email: email.required(),
  code: code.required(),
});

export const googleSignInSchema: ObjectSchema = Joi.object({
  idToken: Joi.string().max(4096).required(),
});

export const appleSignInSchema: ObjectSchema = Joi.object({
  identityToken: Joi.string().max(4096).required(),
  name: Joi.string().trim().max(120),
});

export const refreshSchema: ObjectSchema = Joi.object({
  refreshToken: Joi.string().required(),
});

export function validateBody(schema: ObjectSchema) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const { error, value } = schema.validate(req.body, {
      abortEarly: false,
      stripUnknown: true,
    });

    if (error) {
      next(new BadRequestError(error.details.map((d) => d.message).join('; ')));
      return;
    }

    req.body = value;
    next();
  };
}

export function validateQuery(schema: ObjectSchema) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const { error, value } = schema.validate(req.query, {
      abortEarly: false,
      stripUnknown: true,
    });

    if (error) {
      next(new BadRequestError(error.details.map((d) => d.message).join('; ')));
      return;
    }

    req.query = value;
    next();
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** For router.param: an id that isn't a UUID can't exist, so answer 404 instead of a database error. */
export function requireUuidParam(req: Request, _res: Response, next: NextFunction, value: string): void {
  if (!UUID.test(value)) {
    next(new NotFoundError('We couldn’t find that.'));
    return;
  }
  next();
}
