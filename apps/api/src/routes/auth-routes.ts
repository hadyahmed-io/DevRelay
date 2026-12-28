import { Router } from 'express';
import { AuthController } from '../controllers/auth-controller';
import { requireUserAuth } from '../auth/auth-middleware';
import { createRateLimiter } from '../middleware/rate-limit';

export const authRouter = Router();

const authLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 25 });

authRouter.post('/register', authLimiter, AuthController.register);
authRouter.post('/login', authLimiter, AuthController.login);
authRouter.post('/desktop-bootstrap', authLimiter, AuthController.desktopBootstrap);
authRouter.post('/logout', requireUserAuth, AuthController.logout);
authRouter.get('/me', requireUserAuth, AuthController.me);
authRouter.patch('/profile', requireUserAuth, AuthController.updateProfile);
authRouter.post('/password', authLimiter, requireUserAuth, AuthController.changePassword);
