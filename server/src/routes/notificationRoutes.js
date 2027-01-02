import { Router } from 'express';
import * as notifCtrl from '../controllers/notificationController.js';
import { protect } from '../middleware/auth.js';

const router = Router();
router.use(protect);

router.get('/', notifCtrl.listNotifications);
router.get('/unread-count', notifCtrl.getUnreadCount);
router.put('/read-all', notifCtrl.markAllRead);
router.put('/:id/read', notifCtrl.markRead);
router.delete('/:id', notifCtrl.deleteNotification);

export default router;
