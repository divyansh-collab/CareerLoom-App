import { Router } from 'express';
import * as networkCtrl from '../controllers/networkController.js';
import { protect } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { invitationActionSchema } from '../validators/schemas.js';

const router = Router();
router.use(protect);

router.get('/stats', networkCtrl.getNetworkStats);
router.get('/connections', networkCtrl.getConnections);
router.get('/connections/:userId', networkCtrl.getConnections);
router.get('/invitations', networkCtrl.getPendingInvitations);
router.post('/connect/:userId', networkCtrl.sendConnectionRequest);
router.put('/invitations/:connectionId', validate(invitationActionSchema), networkCtrl.respondToRequest);
router.delete('/connections/:connectionId', networkCtrl.removeConnection);
router.post('/follow', networkCtrl.toggleFollow);
router.get('/follows', networkCtrl.getFollowingAndFollowers);
router.get('/suggestions', networkCtrl.getPeopleSuggestions);
router.get('/catch-ups', networkCtrl.getCatchUps);

export default router;
