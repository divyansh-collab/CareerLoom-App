import { Router } from 'express';
import * as profileCtrl from '../controllers/profileController.js';
import { protect, optionalAuth } from '../middleware/auth.js';
import { uploadImage, verifyUploadedFiles } from '../middleware/upload.js';
import { uploadLimiter } from '../middleware/rateLimiter.js';
import { validate } from '../middleware/validate.js';
import {
  profileUpdateSchema,
  recommendationSchema,
  recommendationStatusSchema,
} from '../validators/schemas.js';

const router = Router();

router.get('/me', protect, profileCtrl.getMyProfile);
router.put('/me', protect, validate(profileUpdateSchema), profileCtrl.updateProfile);
router.post(
  '/me/media/:kind',
  protect,
  uploadLimiter,
  uploadImage.single('file'),
  verifyUploadedFiles,
  profileCtrl.uploadProfileMedia
);
router.get('/me/views', protect, profileCtrl.getMyProfileViews);
router.get('/me/analytics', protect, profileCtrl.getMyAnalytics);

router.post('/me/sections/:section', protect, profileCtrl.addSectionItem);
router.put('/me/sections/:section/:itemId', protect, profileCtrl.updateSectionItem);
router.delete('/me/sections/:section/:itemId', protect, profileCtrl.deleteSectionItem);

router.post('/:userId/endorse', protect, profileCtrl.toggleEndorsement);
router.post('/:userId/recommendations', protect, validate(recommendationSchema), profileCtrl.createRecommendation);
router.put('/recommendations/:id', protect, validate(recommendationStatusSchema), profileCtrl.updateRecommendationStatus);

router.get('/:slugOrId/activity', optionalAuth, profileCtrl.getProfileActivity);
router.get('/:slugOrId', optionalAuth, profileCtrl.getProfile);

export default router;
