import express from 'express';
import { getWallet, payForBooking, topUpWallet } from '../controllers/walletController.js';
import { authorizeRoles, verifyToken } from '../middleware/authMiddleware.js';

const router = express.Router();

router.get('/', verifyToken, getWallet);
router.post('/pay', verifyToken, authorizeRoles('customer'), payForBooking);
router.post('/topup', verifyToken, topUpWallet);

export default router;
