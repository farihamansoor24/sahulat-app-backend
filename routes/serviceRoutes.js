import express from 'express';
import {
  createService,
  deleteService,
  getServiceById,
  getServices,
  updateService,
} from '../controllers/serviceController.js';
import { authorizeRoles, optionalAuth, verifyToken } from '../middleware/authMiddleware.js';

const router = express.Router();

router.get('/', optionalAuth, getServices);
router.get('/:id', optionalAuth, getServiceById);
router.post('/', verifyToken, authorizeRoles('provider', 'admin'), createService);
router.put('/:id', verifyToken, authorizeRoles('provider', 'admin'), updateService);
router.delete('/:id', verifyToken, authorizeRoles('provider', 'admin'), deleteService);

export default router;
