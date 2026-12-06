import express from 'express';
import { createReview, getReviews } from '../controllers/reviewController.js';
import { authorizeRoles, verifyToken } from '../middleware/authMiddleware.js';

const router = express.Router();

router.get('/', getReviews);
router.post('/', verifyToken, authorizeRoles('customer'), createReview);

export default router;
