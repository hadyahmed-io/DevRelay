import { NextFunction, Request, Response } from 'express';
import { getDb } from '../db/database';
import { AuthService, getSessionTtlMs } from '../services/auth-service';
import {
  ChangePasswordSchema,
  LoginUserSchema,
  RegisterUserSchema,
  UpdateUserProfileSchema,
} from '../validation/schemas';
import { AppError } from '../utils/errors';
import { isLoopbackAddress } from '../utils/paths';
import { isDesktopToken } from '../utils/desktop-token';

const COOKIE_NAME = 'devrelay_session';

function setSessionCookie(req: Request, res: Response, token: string): void {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'strict',
    // Follows the connection: the local app is served over plain http, where a secure cookie is dropped.
    secure: req.secure,
    maxAge: getSessionTtlMs(),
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
      setSessionCookie(req, res, result.sessionToken);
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
      setSessionCookie(req, res, result.sessionToken);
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

  public static changePassword(req: Request, res: Response, next: NextFunction): void {
    try {
      const input = ChangePasswordSchema.parse(req.body);
      new AuthService(getDb()).changePassword(req.user!.id, req.sessionToken!, input);
      res.status(200).json({ changed: true });
    } catch (err) {
      next(err);
    }
  }

  public static desktopBootstrap(req: Request, res: Response, next: NextFunction): void {
    try {
      if (!isLoopbackAddress(req.socket?.remoteAddress) || !isDesktopToken(req.headers['x-devrelay-desktop'])) {
        throw new AppError(403, 'FORBIDDEN', 'Only the DevRelay desktop app can sign in without a password.');
      }

      const authService = new AuthService(getDb());
      const result = authService.bootstrapLocalDesktopSession({
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      });
      setSessionCookie(req, res, result.sessionToken);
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
