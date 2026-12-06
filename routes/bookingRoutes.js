import express from 'express';
import {
  createBooking,
  getBookingById,
  getBookings,
  trackBooking,
  updateBookingStatus,
} from '../controllers/bookingController.js';
import { authorizeRoles, verifyToken } from '../middleware/authMiddleware.js';

const router = express.Router();

// Public limited-info tracking endpoint
router.get('/track/:trackingNumber', trackBooking);

router.post('/', verifyToken, authorizeRoles('customer'), createBooking);
router.get('/', verifyToken, getBookings);
router.get('/:id', verifyToken, getBookingById);
router.patch('/:id/status', verifyToken, updateBookingStatus);

export default router;
