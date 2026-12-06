import express from 'express';
import { createFaq, deleteFaq, getFaqs } from '../controllers/faqController.js';
import { authorizeRoles, verifyToken } from '../middleware/authMiddleware.js';

const router = express.Router();

router.get('/', getFaqs);
router.post('/', verifyToken, authorizeRoles('admin'), createFaq);
router.delete('/:id', verifyToken, authorizeRoles('admin'), deleteFaq);

export default router;
