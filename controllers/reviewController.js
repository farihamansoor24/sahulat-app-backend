import Booking from '../models/Booking.js';
import Review from '../models/Review.js';
import { createAndEmitNotification } from '../utils/notificationHelper.js';
import { asCleanString, isValidObjectId } from '../utils/sanitize.js';

export async function getReviews(req, res, next) {
  try {
    const providerId = asCleanString(req.query.providerId, 64);
    const serviceId = asCleanString(req.query.serviceId, 64);

    const filter = {};
    if (providerId) {
      if (!isValidObjectId(providerId)) {
        return res.status(400).json({ success: false, message: 'Invalid providerId.' });
      }
      filter.providerId = providerId;
    }
    if (serviceId) {
      if (!isValidObjectId(serviceId)) {
        return res.status(400).json({ success: false, message: 'Invalid serviceId.' });
      }
      filter.serviceId = serviceId;
    }

    const reviews = await Review.find(filter)
      .populate('customerId', 'name area')
      .populate('providerId', 'name providerProfile.ratingAvg')
      .populate('serviceId', 'title category')
      .sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: reviews.length,
      reviews,
    });
  } catch (error) {
    return next(error);
  }
}

export async function createReview(req, res, next) {
  try {
    const bookingId = asCleanString(req.body.bookingId, 64);
    const rating = Number(req.body.rating);
    const comment = asCleanString(req.body.comment, 1000);

    if (!isValidObjectId(bookingId)) {
      return res.status(400).json({ success: false, message: 'Valid bookingId is required.' });
    }

    if (Number.isNaN(rating) || rating < 1 || rating > 5) {
      return res.status(400).json({
        success: false,
        message: 'Rating must be a number between 1 and 5.',
      });
    }

    const booking = await Booking.findById(bookingId);
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found.' });
    }

    if (String(booking.customerId) !== String(req.user._id)) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: you can only review your own completed bookings.',
      });
    }

    if (booking.status !== 'Completed') {
      return res.status(400).json({
        success: false,
        message: 'Reviews can only be submitted after a booking is Completed.',
      });
    }

    const existingReview = await Review.findOne({ bookingId: booking._id });
    if (existingReview) {
      return res.status(409).json({
        success: false,
        message: 'A review has already been submitted for this booking.',
      });
    }

    const review = await Review.create({
      bookingId: booking._id,
      customerId: req.user._id,
      providerId: booking.providerId,
      serviceId: booking.serviceId,
      rating,
      comment,
    });

    await createAndEmitNotification({
      recipientId: booking.providerId,
      title: 'New Customer Review',
      message: `${req.user.name} rated booking ${booking.trackingNumber} ${rating}/5 stars.`,
      bookingId: booking._id,
      type: 'system',
    });

    const populated = await Review.findById(review._id)
      .populate('customerId', 'name area')
      .populate('serviceId', 'title category');

    return res.status(201).json({
      success: true,
      message: 'Review submitted successfully.',
      review: populated,
    });
  } catch (error) {
    return next(error);
  }
}
