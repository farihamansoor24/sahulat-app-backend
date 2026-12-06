import express from 'express';
import {
  getProviderById,
  getProviders,
  onboardProvider,
  updateAvailability,
  verifyProvider,
} from '../controllers/providerController.js';
import { authorizeRoles, optionalAuth, verifyToken } from '../middleware/authMiddleware.js';
import uploadProviderDocs from '../middleware/uploadMiddleware.js';

const router = express.Router();

router.get('/', optionalAuth, getProviders);
router.post(
  '/onboard',
  verifyToken,
  authorizeRoles('provider'),
  uploadProviderDocs.array('documents', 5),
  onboardProvider
);
router.put('/availability', verifyToken, authorizeRoles('provider'), updateAvailability);
router.get('/:id', optionalAuth, getProviderById);
router.patch('/:id/verify', verifyToken, authorizeRoles('admin'), verifyProvider);

export default router;
