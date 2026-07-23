import { Router } from 'express';
import * as authController from '../controllers/auth.controller';
import { authenticate } from '../middleware/auth';

const router = Router();

// POST /api/auth/register - Register a new user
router.post('/register', authController.register);

// POST /api/auth/login - Login user
router.post('/login', authController.login);

// POST /api/auth/2fa/setup - Setup 2FA
router.post('/2fa/setup', authenticate, authController.setup2FA);

// POST /api/auth/2fa/verify - Verify 2FA token
router.post('/2fa/verify', authenticate, authController.verify2FA);

// POST /api/auth/forgot-password - Request password reset
router.post('/forgot-password', authController.forgotPassword);

// POST /api/auth/reset-password - Reset password
router.post('/reset-password', authController.resetPassword);

export default router;
