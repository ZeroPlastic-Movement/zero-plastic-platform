import { Request, Response, NextFunction } from 'express';
import * as authService from '../services/authService';

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<void>;

function asyncHandler(fn: Handler) {
  return (req: Request, res: Response, next: NextFunction): void => {
    fn(req, res, next).catch(next);
  };
}

export const requestEmailCode = asyncHandler(async (req, res) => {
  const result = await authService.requestEmailCode(req.body.email);
  res.status(202).json({ message: 'Code sent', ...result });
});

export const deleteAccountWithEmailCode = asyncHandler(async (req, res) => {
  await authService.deleteAccountWithEmailCode(req.body.email, req.body.code);
  res.status(204).send();
});

export const verifyEmailCode = asyncHandler(async (req, res) => {
  const result = await authService.verifyEmailCode(req.body.email, req.body.code);
  res.status(200).json(result);
});

export const google = asyncHandler(async (req, res) => {
  const result = await authService.signInWithGoogle(req.body.idToken);
  res.status(200).json(result);
});

export const apple = asyncHandler(async (req, res) => {
  const result = await authService.signInWithApple(req.body.identityToken, req.body.name);
  res.status(200).json(result);
});

export const refresh = asyncHandler(async (req, res) => {
  const tokens = await authService.refreshTokens(req.body.refreshToken);
  res.status(200).json(tokens);
});

export const logout = asyncHandler(async (req, res) => {
  await authService.logout(req.body.refreshToken);
  res.status(204).send();
});

export const me = asyncHandler(async (req, res) => {
  res.status(200).json({ user: req.user });
});
