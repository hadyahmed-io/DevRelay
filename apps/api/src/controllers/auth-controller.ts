import { NextFunction, Request, Response } from 'express';
import { getDb } from '../db/database';
import { AuthService } from '../services/auth-service';
import {
  LoginUserSchema,
  RegisterUserSchema,
  UpdateUserProfileSchema,
} from '../validation/schemas';
import { AppError } from '../utils/errors';
import { isLoopbackAddress } from '../utils/paths';

const COOKIE_NAME = 'devrelay_session';

function setSessionCookie(res: Response, token: string): void {
  const isProd = process.env.NODE_ENV === 'production';
  const ttlHours = Number(process.env.SESSION_TTL_HOURS || 168);
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd,
    maxAge: ttlHours * 3600 * 1000,
    path: '/',
  });
}

export class AuthController {
  public static register(req: Request, res: Response, next: NextFunction): void {
    try {
      const input = RegisterUserSchema.parse(req.body);
      const authService = new AuthService(getDb());
      const result = authService.register(input, {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      });
      setSessionCookie(res, result.sessionToken);
      res.status(201).json({
        user: result.user,
        sessionToken: result.sessionToken,
        workspaces: result.workspaces,
      });
    } catch (err) {
      next(err);
    }
  }

  public static login(req: Request, res: Response, next: NextFunction): void {
    try {
      const input = LoginUserSchema.parse(req.body);
      const authService = new AuthService(getDb());
      const result = authService.login(input, {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      });
      setSessionCookie(res, result.sessionToken);
      res.status(200).json({
        user: result.user,
        sessionToken: result.sessionToken,
        workspaces: result.workspaces,
      });
    } catch (err) {
      next(err);
    }
  }

  public static logout(req: Request, res: Response, next: NextFunction): void {
    try {
      const authService = new AuthService(getDb());
      if (req.sessionToken) {
        authService.logout(req.sessionToken);
      }
      res.clearCookie(COOKIE_NAME, { path: '/' });
      res.status(200).json({ loggedOut: true });
    } catch (err) {
      next(err);
    }
  }

  public static me(req: Request, res: Response, next: NextFunction): void {
    try {
      const authService = new AuthService(getDb());
      const { user, workspaces } = authService.validateSession(req.sessionToken!);
      res.status(200).json({
        user,
        sessionToken: req.sessionToken,
        workspaces,
      });
    } catch (err) {
      next(err);
    }
  }

  public static updateProfile(req: Request, res: Response, next: NextFunction): void {
    try {
      const input = UpdateUserProfileSchema.parse(req.body);
      const authService = new AuthService(getDb());
      const user = authService.updateProfile(req.user!.id, input);
      res.status(200).json({ user });
    } catch (err) {
      next(err);
    }
  }

  public static desktopBootstrap(req: Request, res: Response, next: NextFunction): void {
    try {
      const remoteIp = req.socket?.remoteAddress || req.ip;
      if (!isLoopbackAddress(remoteIp)) {
        throw new AppError(
          403,
          'FORBIDDEN',
          'Local desktop bootstrap is only permitted from loopback interfaces.'
        );
      }

      const authService = new AuthService(getDb());
      const result = authService.bootstrapLocalDesktopSession({
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      });
      setSessionCookie(res, result.sessionToken);
      res.status(200).json({
        user: result.user,
        sessionToken: result.sessionToken,
        workspaces: result.workspaces,
      });
    } catch (err) {
      next(err);
    }
  }
}
