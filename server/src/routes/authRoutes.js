import { Router } from 'express';
import * as authCtrl from '../controllers/authController.js';
import { protect } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { authLimiter } from '../middleware/rateLimiter.js';
import { verifyTrustedOrigin } from '../middleware/csrf.js';
import {
  registerSchema,
  loginSchema,
  verifyEmailSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  changePasswordSchema,
  settingsSchema,
  premiumSchema,
} from '../validators/schemas.js';

const router = Router();

router.post('/register', authLimiter, validate(registerSchema), authCtrl.register);
router.post('/login', authLimiter, validate(loginSchema), authCtrl.login);
router.post('/refresh', verifyTrustedOrigin, authCtrl.refresh);
router.post('/logout', verifyTrustedOrigin, authCtrl.logout);
router.post('/verify-email', authLimiter, validate(verifyEmailSchema), authCtrl.verifyEmail);
router.post('/forgot-password', authLimiter, validate(forgotPasswordSchema), authCtrl.forgotPassword);
router.post('/reset-password', authLimiter, validate(resetPasswordSchema), authCtrl.resetPassword);

router.get('/me', protect, authCtrl.me);
router.put('/change-password', protect, validate(changePasswordSchema), authCtrl.changePassword);
router.put('/settings', protect, validate(settingsSchema), authCtrl.updateSettings);
router.get('/blocked-muted', protect, authCtrl.getBlockedAndMuted);
router.post('/block/:userId', protect, authCtrl.toggleBlockUser);
router.post('/mute/:userId', protect, authCtrl.toggleMuteUser);
router.get('/sessions', protect, authCtrl.listSessions);
router.delete('/sessions/:sessionId', protect, authCtrl.revokeSession);
router.put('/premium', protect, validate(premiumSchema), authCtrl.upgradePremium);

export default router;
