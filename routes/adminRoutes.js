import express from 'express';
import { getAdminOverview } from '../controllers/adminController.js';
import { authorizeRoles, verifyToken } from '../middleware/authMiddleware.js';

const router = express.Router();

router.get('/overview', verifyToken, authorizeRoles('admin'), getAdminOverview);

export default router;
