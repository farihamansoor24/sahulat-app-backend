import express from 'express';
import { getAdminOverview, seedDemoData } from '../controllers/adminController.js';
import { authorizeRoles, verifyToken } from '../middleware/authMiddleware.js';

const router = express.Router();

router.get('/overview', verifyToken, authorizeRoles('admin'), getAdminOverview);
router.post('/seed', verifyToken, authorizeRoles('admin'), seedDemoData);

export default router;
