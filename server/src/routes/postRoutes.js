import { Router } from 'express';
import * as postCtrl from '../controllers/postController.js';
import { protect, optionalAuth } from '../middleware/auth.js';
import { upload, verifyUploadedFiles } from '../middleware/upload.js';
import { uploadLimiter } from '../middleware/rateLimiter.js';
import { validate } from '../middleware/validate.js';
import { reactionSchema, commentSchema } from '../validators/schemas.js';

const router = Router();

router.get('/feed', optionalAuth, postCtrl.fetchFeed);
router.get('/saved', protect, postCtrl.getSavedPosts);
router.get('/hashtags/trending', optionalAuth, postCtrl.getTrendingHashtags);

router.post('/', protect, uploadLimiter, upload.array('files', 6), verifyUploadedFiles, postCtrl.createPost);
router.get('/:id', optionalAuth, postCtrl.getSinglePost);
router.put('/:id', protect, postCtrl.updatePost);
router.delete('/:id', protect, postCtrl.deletePost);
router.post('/:id/react', protect, validate(reactionSchema), postCtrl.reactToPost);
router.post('/:id/vote', protect, postCtrl.votePoll);
router.post('/:id/save', protect, postCtrl.toggleSavePost);
router.post('/:id/impression', optionalAuth, postCtrl.recordImpression);

router.get('/:id/comments', optionalAuth, postCtrl.getComments);
router.post('/:id/comments', protect, validate(commentSchema), postCtrl.addComment);
router.put('/comments/:commentId', protect, postCtrl.updateComment);
router.delete('/comments/:commentId', protect, postCtrl.deleteComment);
router.post('/comments/:commentId/react', protect, postCtrl.reactToComment);

export default router;
