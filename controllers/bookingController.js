import Booking from '../models/Booking.js';
import Service from '../models/Service.js';
import User from '../models/User.js';
import { emitBookingStatusUpdated, emitNewJobAlert } from '../sockets/socketHandler.js';
import { createAndEmitNotification } from '../utils/notificationHelper.js';
import { asCleanString, escapeRegex, isValidObjectId } from '../utils/sanitize.js';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const VALID_TRANSITIONS = {
  Requested: ['Accepted', 'Cancelled'],
  Accepted: ['On the way', 'Cancelled'],
  'On the way': ['In Progress', 'Cancelled'],
  'In Progress': ['Completed'],
  Completed: [],
  Cancelled: [],
};

function parseMinutes(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function getWeekdayFromDate(dateStr) {
  const [year, month, day] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return WEEKDAYS[dt.getUTCDay()];
}

export async function createBooking(req, res, next) {
  try {
    const serviceId = asCleanString(req.body.serviceId, 64);
    const address = asCleanString(req.body.address, 300);
    const slotDate = asCleanString(req.body.slotDate, 20);
    const slotTime = asCleanString(req.body.slotTime, 10);
    const notes = asCleanString(req.body.notes, 500);
    const requestedArea = asCleanString(req.body.area, 120);

    if (!isValidObjectId(serviceId)) {
      return res.status(400).json({ success: false, message: 'Valid serviceId is required.' });
    }

    if (!address || !/^\d{4}-\d{2}-\d{2}$/.test(slotDate) || !/^([01]\d|2[0-3]):([0-5]\d)$/.test(slotTime)) {
      return res.status(400).json({
        success: false,
        message: 'Valid address, slotDate (YYYY-MM-DD), and slotTime (HH:mm) are required.',
      });
    }

    const service = await Service.findOne({ _id: serviceId, isActive: true });
    if (!service) {
      return res.status(404).json({ success: false, message: 'Active service not found.' });
    }

    const provider = await User.findOne({ _id: service.providerId, role: 'provider' });
    if (!provider || provider.providerProfile?.verificationStatus !== 'verified') {
      return res.status(400).json({
        success: false,
        message: 'The provider for this service is not currently verified.',
      });
    }

    if (String(provider._id) === String(req.user._id)) {
      return res.status(400).json({
        success: false,
        message: 'You cannot book your own service.',
      });
    }

    // Check provider availability schedule if slots are configured
    const slots = provider.providerProfile?.availabilitySlots || [];
    if (slots.length > 0) {
      const bookingDay = getWeekdayFromDate(slotDate);
      const bookingMins = parseMinutes(slotTime);
      const matchingSlot = slots.find(
        (slot) =>
          slot.isAvailable &&
          slot.day === bookingDay &&
          bookingMins >= parseMinutes(slot.startTime) &&
          bookingMins < parseMinutes(slot.endTime)
      );

      if (!matchingSlot) {
        return res.status(409).json({
          success: false,
          message: `Provider is not available on ${bookingDay} at ${slotTime}.`,
        });
      }
    }

    // Prevent double booking for same provider + slotDate + slotTime
    const conflict = await Booking.findOne({
      providerId: provider._id,
      slotDate,
      slotTime,
      status: { $ne: 'Cancelled' },
    });

    if (conflict) {
      return res.status(409).json({
        success: false,
        message: `Slot ${slotDate} at ${slotTime} is already booked for this provider.`,
      });
    }

    const booking = await Booking.create({
      customerId: req.user._id,
      providerId: provider._id,
      serviceId: service._id,
      category: service.category,
      area: requestedArea || service.area || req.user.area,
      address,
      slotDate,
      slotTime,
      amount: service.basePrice,
      notes,
      status: 'Requested',
      paymentStatus: 'Unpaid',
      statusHistory: [
        {
          status: 'Requested',
          updatedBy: req.user._id,
          note: 'Booking requested by customer',
          changedAt: new Date(),
        },
      ],
    });

    const populatedBooking = await Booking.findById(booking._id)
      .populate('customerId', 'name area phone')
      .populate('providerId', 'name area phone providerProfile.category')
      .populate('serviceId', 'title category basePrice durationMinutes');

    await createAndEmitNotification({
      recipientId: provider._id,
      title: 'New Job Alert',
      message: `${req.user.name} requested ${service.title} (${booking.trackingNumber}) on ${slotDate} at ${slotTime}.`,
      bookingId: booking._id,
      type: 'booking',
    });

    emitNewJobAlert(provider._id, {
      bookingId: booking._id,
      trackingNumber: booking.trackingNumber,
      serviceTitle: service.title,
      category: booking.category,
      area: booking.area,
      slotDate,
      slotTime,
      amount: booking.amount,
      customerName: req.user.name,
    });

    return res.status(201).json({
      success: true,
      message: 'Booking created successfully.',
      booking: populatedBooking,
    });
  } catch (error) {
    return next(error);
  }
}

export async function getBookings(req, res, next) {
  try {
    const status = asCleanString(req.query.status, 30);
    const category = asCleanString(req.query.category, 20);
    const area = asCleanString(req.query.area, 120);

    const filter = {};
    if (req.user.role === 'customer') {
      filter.customerId = req.user._id;
    } else if (req.user.role === 'provider') {
      filter.providerId = req.user._id;
    }

    if (status) {
      filter.status = status;
    }
    if (category && ['Home', 'Health'].includes(category)) {
      filter.category = category;
    }
    if (area) {
      filter.area = { $regex: escapeRegex(area), $options: 'i' };
    }

    const bookings = await Booking.find(filter)
      .populate('customerId', 'name email area phone')
      .populate('providerId', 'name email area phone providerProfile.category providerProfile.ratingAvg')
      .populate('serviceId', 'title category basePrice durationMinutes')
      .sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: bookings.length,
      bookings,
    });
  } catch (error) {
    return next(error);
  }
}

export async function getBookingById(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: 'Invalid booking ID.' });
    }

    const booking = await Booking.findById(id)
      .populate('customerId', 'name email area phone')
      .populate('providerId', 'name email area phone providerProfile.category providerProfile.ratingAvg')
      .populate('serviceId', 'title category basePrice durationMinutes')
      .populate('statusHistory.updatedBy', 'name role');

    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found.' });
    }

    const isCustomer = String(booking.customerId._id) === String(req.user._id);
    const isProvider = String(booking.providerId._id) === String(req.user._id);
    const isAdmin = req.user.role === 'admin';

    if (!isCustomer && !isProvider && !isAdmin) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: you do not have access to this booking.',
      });
    }

    return res.status(200).json({
      success: true,
      booking,
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * Public limited-info tracking endpoint (no PII exposed).
 */
export async function trackBooking(req, res, next) {
  try {
    const trackingNumber = asCleanString(req.params.trackingNumber, 40).toUpperCase();
    if (!trackingNumber) {
      return res.status(400).json({
        success: false,
        message: 'Tracking number is required.',
      });
    }

    const booking = await Booking.findOne({ trackingNumber })
      .select('trackingNumber category area slotDate slotTime status paymentStatus statusHistory createdAt updatedAt')
      .populate('serviceId', 'title category durationMinutes')
      .populate('providerId', 'name providerProfile.category providerProfile.ratingAvg');

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: `No booking found with tracking number ${trackingNumber}.`,
      });
    }

    const sanitizedHistory = (booking.statusHistory || []).map((entry) => ({
      status: entry.status,
      note: entry.note,
      changedAt: entry.changedAt,
    }));

    return res.status(200).json({
      success: true,
      tracking: {
        trackingNumber: booking.trackingNumber,
        status: booking.status,
        paymentStatus: booking.paymentStatus,
        category: booking.category,
        area: booking.area,
        slotDate: booking.slotDate,
        slotTime: booking.slotTime,
        serviceTitle: booking.serviceId?.title || 'Sahulat Service',
        providerName: booking.providerId?.name || 'Assigned Provider',
        providerRating: booking.providerId?.providerProfile?.ratingAvg ?? 0,
        statusHistory: sanitizedHistory,
        updatedAt: booking.updatedAt,
      },
    });
  } catch (error) {
    return next(error);
  }
}

export async function updateBookingStatus(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: 'Invalid booking ID.' });
    }

    const nextStatus = asCleanString(req.body.status, 30);
    const note = asCleanString(req.body.note, 400);

    const booking = await Booking.findById(id);
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found.' });
    }

    const isCustomer = String(booking.customerId) === String(req.user._id);
    const isProvider = String(booking.providerId) === String(req.user._id);
    const isAdmin = req.user.role === 'admin';

    if (!isCustomer && !isProvider && !isAdmin) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: you do not have permission to update this booking.',
      });
    }

    const allowedNext = VALID_TRANSITIONS[booking.status] || [];
    if (!allowedNext.includes(nextStatus)) {
      return res.status(400).json({
        success: false,
        message: `Invalid status transition from '${booking.status}' to '${nextStatus}'.`,
      });
    }

    // Customers may only cancel bookings while still Requested or Accepted
    if (isCustomer && !isAdmin) {
      if (nextStatus !== 'Cancelled' || !['Requested', 'Accepted'].includes(booking.status)) {
        return res.status(403).json({
          success: false,
          message: 'Customers can only cancel bookings in Requested or Accepted status.',
        });
      }
    }

    // Append-only update to statusHistory
    booking.status = nextStatus;
    booking.statusHistory.push({
      status: nextStatus,
      updatedBy: req.user._id,
      note: note || `Status updated to ${nextStatus}`,
      changedAt: new Date(),
    });

    await booking.save();

    const populated = await Booking.findById(booking._id)
      .populate('customerId', 'name area')
      .populate('providerId', 'name area')
      .populate('serviceId', 'title category');

    // Notify customer when provider/admin updates status, or notify provider if customer cancelled
    if (isCustomer && nextStatus === 'Cancelled') {
      await createAndEmitNotification({
        recipientId: booking.providerId,
        title: 'Booking Cancelled',
        message: `Booking ${booking.trackingNumber} was cancelled by the customer.`,
        bookingId: booking._id,
        type: 'booking',
      });
    } else {
      await createAndEmitNotification({
        recipientId: booking.customerId,
        title: `Booking ${nextStatus}`,
        message: `Your booking ${booking.trackingNumber} is now '${nextStatus}'.`,
        bookingId: booking._id,
        type: 'booking',
      });
    }

    emitBookingStatusUpdated(booking.customerId, booking.providerId, {
      bookingId: booking._id,
      trackingNumber: booking.trackingNumber,
      status: booking.status,
      note: note || `Status updated to ${nextStatus}`,
      updatedAt: booking.updatedAt,
    });

    return res.status(200).json({
      success: true,
      message: `Booking status updated to ${nextStatus}.`,
      booking: populated,
    });
  } catch (error) {
    return next(error);
  }
}
