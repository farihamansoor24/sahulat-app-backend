import crypto from 'crypto';
import Booking from '../models/Booking.js';
import User from '../models/User.js';
import WalletTransaction from '../models/WalletTransaction.js';
import { emitBookingStatusUpdated } from '../sockets/socketHandler.js';
import { createAndEmitNotification } from '../utils/notificationHelper.js';
import { asCleanString, isValidObjectId } from '../utils/sanitize.js';

function generateReceiptCode() {
  const random = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `RCP-2026-${random}`;
}

export async function getWallet(req, res, next) {
  try {
    const [user, transactions] = await Promise.all([
      User.findById(req.user._id).select('walletBalance name email role'),
      WalletTransaction.find({ userId: req.user._id })
        .populate('bookingId', 'trackingNumber status category amount')
        .sort({ createdAt: -1 })
        .limit(50),
    ]);

    return res.status(200).json({
      success: true,
      walletBalance: user?.walletBalance ?? 0,
      transactions,
    });
  } catch (error) {
    return next(error);
  }
}

export async function payForBooking(req, res, next) {
  try {
    const idempotencyKey = asCleanString(req.get('Idempotency-Key'), 160);
    const bookingId = asCleanString(req.body.bookingId, 64);

    if (!idempotencyKey) {
      return res.status(400).json({
        success: false,
        message: 'Idempotency-Key header is required for wallet payments.',
      });
    }

    if (!isValidObjectId(bookingId)) {
      return res.status(400).json({
        success: false,
        message: 'Valid bookingId is required.',
      });
    }

    // Check existing idempotency record first
    const existingTx = await WalletTransaction.findOne({ idempotencyKey });
    if (existingTx) {
      if (String(existingTx.userId) !== String(req.user._id)) {
        return res.status(409).json({
          success: false,
          message: 'Idempotency-Key has already been used by another account.',
        });
      }

      const [freshUser, freshBooking] = await Promise.all([
        User.findById(req.user._id).select('walletBalance'),
        Booking.findById(existingTx.bookingId).select('trackingNumber paymentStatus status amount'),
      ]);

      return res.status(200).json({
        success: true,
        idempotentReplay: true,
        message: 'Payment already processed for this Idempotency-Key.',
        walletBalance: freshUser?.walletBalance ?? 0,
        transaction: existingTx,
        booking: freshBooking,
      });
    }

    const booking = await Booking.findById(bookingId);
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found.' });
    }

    if (String(booking.customerId) !== String(req.user._id)) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: you can only pay for your own bookings.',
      });
    }

    if (booking.status === 'Cancelled') {
      return res.status(400).json({
        success: false,
        message: 'Cancelled bookings cannot be paid.',
      });
    }

    if (booking.paymentStatus === 'Paid') {
      return res.status(409).json({
        success: false,
        message: 'This booking is already paid.',
      });
    }

    const amount = booking.amount;

    // Atomic balance check & deduction prevents concurrent double-spend
    const debitedUser = await User.findOneAndUpdate(
      {
        _id: req.user._id,
        walletBalance: { $gte: amount },
      },
      {
        $inc: { walletBalance: -amount },
      },
      { new: true }
    );

    if (!debitedUser) {
      return res.status(402).json({
        success: false,
        message: `Insufficient Sahulat Wallet balance. Required: PKR ${amount}. Please top up your wallet.`,
      });
    }

    let customerTx;
    try {
      customerTx = await WalletTransaction.create({
        idempotencyKey,
        userId: req.user._id,
        bookingId: booking._id,
        amount,
        type: 'debit',
        receiptCode: generateReceiptCode(),
        status: 'completed',
        description: `Payment for booking ${booking.trackingNumber}`,
      });
    } catch (txError) {
      // Roll back balance deduction if transaction write fails (e.g. concurrent idempotency collision)
      await User.findByIdAndUpdate(req.user._id, { $inc: { walletBalance: amount } });

      if (txError.code === 11000) {
        const replayTx = await WalletTransaction.findOne({ idempotencyKey });
        const freshUser = await User.findById(req.user._id).select('walletBalance');
        return res.status(200).json({
          success: true,
          idempotentReplay: true,
          message: 'Payment already processed for this Idempotency-Key.',
          walletBalance: freshUser?.walletBalance ?? 0,
          transaction: replayTx,
        });
      }
      throw txError;
    }

    // Credit provider wallet and record provider credit ledger entry
    await Promise.all([
      User.findByIdAndUpdate(booking.providerId, { $inc: { walletBalance: amount } }),
      WalletTransaction.create({
        idempotencyKey: `${idempotencyKey}-provider-credit`,
        userId: booking.providerId,
        bookingId: booking._id,
        amount,
        type: 'credit',
        receiptCode: generateReceiptCode(),
        status: 'completed',
        description: `Earnings from booking ${booking.trackingNumber}`,
      }),
      Booking.findByIdAndUpdate(booking._id, { paymentStatus: 'Paid' }),
    ]);

    const updatedBooking = await Booking.findById(booking._id).select(
      'trackingNumber paymentStatus status amount'
    );

    await Promise.all([
      createAndEmitNotification({
        recipientId: req.user._id,
        title: 'Payment Confirmed',
        message: `Paid PKR ${amount} for booking ${booking.trackingNumber}. Receipt: ${customerTx.receiptCode}.`,
        bookingId: booking._id,
        type: 'payment',
      }),
      createAndEmitNotification({
        recipientId: booking.providerId,
        title: 'Payment Received',
        message: `Customer paid PKR ${amount} for booking ${booking.trackingNumber}.`,
        bookingId: booking._id,
        type: 'payment',
      }),
    ]);

    emitBookingStatusUpdated(booking.customerId, booking.providerId, {
      bookingId: booking._id,
      trackingNumber: booking.trackingNumber,
      status: booking.status,
      paymentStatus: 'Paid',
    });

    return res.status(200).json({
      success: true,
      idempotentReplay: false,
      message: 'Payment completed successfully via Sahulat Wallet.',
      walletBalance: debitedUser.walletBalance,
      transaction: customerTx,
      booking: updatedBooking,
    });
  } catch (error) {
    return next(error);
  }
}

export async function topUpWallet(req, res, next) {
  try {
    const amount = Number(req.body.amount);
    const headerKey = asCleanString(req.get('Idempotency-Key'), 160);
    const idempotencyKey = headerKey || `topup-${req.user._id}-${crypto.randomUUID()}`;

    if (Number.isNaN(amount) || amount < 100 || amount > 100000) {
      return res.status(400).json({
        success: false,
        message: 'Top-up amount must be between PKR 100 and PKR 100,000.',
      });
    }

    if (headerKey) {
      const existing = await WalletTransaction.findOne({ idempotencyKey });
      if (existing) {
        if (String(existing.userId) !== String(req.user._id)) {
          return res.status(409).json({
            success: false,
            message: 'Idempotency-Key already belongs to another user.',
          });
        }
        const freshUser = await User.findById(req.user._id).select('walletBalance');
        return res.status(200).json({
          success: true,
          idempotentReplay: true,
          walletBalance: freshUser?.walletBalance ?? 0,
          transaction: existing,
        });
      }
    }

    const updatedUser = await User.findByIdAndUpdate(
      req.user._id,
      { $inc: { walletBalance: amount } },
      { new: true }
    ).select('walletBalance');

    const transaction = await WalletTransaction.create({
      idempotencyKey,
      userId: req.user._id,
      bookingId: null,
      amount,
      type: 'credit',
      receiptCode: generateReceiptCode(),
      status: 'completed',
      description: `Sahulat Wallet top-up of PKR ${amount}`,
    });

    return res.status(200).json({
      success: true,
      message: `PKR ${amount} added to your Sahulat Wallet.`,
      walletBalance: updatedUser.walletBalance,
      transaction,
    });
  } catch (error) {
    return next(error);
  }
}
