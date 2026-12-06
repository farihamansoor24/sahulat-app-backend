import { uploadDocument } from '../config/cloudinary.js';
import Booking from '../models/Booking.js';
import Review from '../models/Review.js';
import Service from '../models/Service.js';
import User from '../models/User.js';
import { emitToAdmins } from '../sockets/socketHandler.js';
import { createAndEmitNotification } from '../utils/notificationHelper.js';
import { asCleanString, escapeRegex, isValidObjectId } from '../utils/sanitize.js';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function parseMinutes(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function getWeekdayFromDate(dateStr) {
  const [year, month, day] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return WEEKDAYS[dt.getUTCDay()];
}

export async function getProviders(req, res, next) {
  try {
    const category = asCleanString(req.query.category, 20);
    const area = asCleanString(req.query.area, 120);
    const search = asCleanString(req.query.search, 120);
    const requestedStatus = asCleanString(req.query.verificationStatus, 20);

    const filter = { role: 'provider' };

    // Only admins can query unverified/pending/rejected providers globally
    if (req.user?.role === 'admin' && requestedStatus) {
      if (['unverified', 'pending', 'verified', 'rejected'].includes(requestedStatus)) {
        filter['providerProfile.verificationStatus'] = requestedStatus;
      }
    } else if (req.user?.role !== 'admin') {
      filter['providerProfile.verificationStatus'] = 'verified';
    }

    if (category && ['Home', 'Health'].includes(category)) {
      filter['providerProfile.category'] = category;
    }

    if (area) {
      filter.area = { $regex: escapeRegex(area), $options: 'i' };
    }

    if (search) {
      const regex = new RegExp(escapeRegex(search), 'i');
      filter.$or = [{ name: regex }, { area: regex }, { 'providerProfile.bio': regex }];
    }

    const providers = await User.find(filter)
      .select('name email area phone role providerProfile createdAt')
      .sort({ 'providerProfile.ratingAvg': -1, createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: providers.length,
      providers,
    });
  } catch (error) {
    return next(error);
  }
}

export async function getProviderById(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: 'Invalid provider ID.' });
    }

    const provider = await User.findOne({ _id: id, role: 'provider' }).select(
      'name email area phone role providerProfile createdAt'
    );

    if (!provider) {
      return res.status(404).json({ success: false, message: 'Provider not found.' });
    }

    const isSelfOrAdmin =
      req.user &&
      (req.user.role === 'admin' || String(req.user._id) === String(provider._id));

    if (!isSelfOrAdmin && provider.providerProfile?.verificationStatus !== 'verified') {
      return res.status(404).json({ success: false, message: 'Provider not found.' });
    }

    const [services, reviews] = await Promise.all([
      Service.find({ providerId: provider._id, isActive: true }).sort({ createdAt: -1 }),
      Review.find({ providerId: provider._id })
        .populate('customerId', 'name area')
        .populate('serviceId', 'title category')
        .sort({ createdAt: -1 })
        .limit(20),
    ]);

    return res.status(200).json({
      success: true,
      provider,
      services,
      reviews,
    });
  } catch (error) {
    return next(error);
  }
}

export async function onboardProvider(req, res, next) {
  try {
    const category = asCleanString(req.body.category, 20);
    const bio = asCleanString(req.body.bio, 1000);
    const experienceYears = Number(req.body.experienceYears ?? 0);
    const area = asCleanString(req.body.area, 120);
    const phone = asCleanString(req.body.phone, 30);

    if (!['Home', 'Health'].includes(category)) {
      return res.status(400).json({
        success: false,
        message: 'Category must be either Home or Health.',
      });
    }

    if (Number.isNaN(experienceYears) || experienceYears < 0 || experienceYears > 60) {
      return res.status(400).json({
        success: false,
        message: 'experienceYears must be between 0 and 60.',
      });
    }

    const uploadedUrls = [];
    if (Array.isArray(req.files) && req.files.length > 0) {
      for (const file of req.files) {
        const result = await uploadDocument(file, 'sahulat/provider-docs');
        uploadedUrls.push(result.url);
      }
    }

    const provider = await User.findById(req.user._id);
    if (!provider) {
      return res.status(404).json({ success: false, message: 'Provider account not found.' });
    }

    const existingDocs = provider.providerProfile?.documentUrls || [];
    const combinedDocs = uploadedUrls.length > 0 ? uploadedUrls : existingDocs;

    if (combinedDocs.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Please upload at least one verification document (CNIC/License/Certificate).',
      });
    }

    if (area) provider.area = area;
    if (phone) provider.phone = phone;

    provider.providerProfile = {
      ...provider.providerProfile?.toObject?.(),
      category,
      experienceYears,
      bio,
      documentUrls: combinedDocs,
      verificationStatus: 'pending',
      rejectionReason: '',
    };

    await provider.save();

    // Notify all admins of pending onboarding review
    const admins = await User.find({ role: 'admin' }).select('_id');
    await Promise.all(
      admins.map((admin) =>
        createAndEmitNotification({
          recipientId: admin._id,
          title: 'Provider Onboarding Submitted',
          message: `${provider.name} (${category}) submitted verification documents for review.`,
          type: 'verification',
        })
      )
    );
    emitToAdmins('provider_onboarding_submitted', {
      providerId: provider._id,
      name: provider.name,
      category,
      area: provider.area,
    });

    return res.status(200).json({
      success: true,
      message: 'Onboarding profile submitted and pending admin verification.',
      user: provider.toSafeJSON(),
    });
  } catch (error) {
    return next(error);
  }
}

export async function updateAvailability(req, res, next) {
  try {
    const rawSlots = req.body.availabilitySlots;
    if (!Array.isArray(rawSlots)) {
      return res.status(400).json({
        success: false,
        message: 'availabilitySlots must be an array of slot objects.',
      });
    }

    const normalizedSlots = [];
    const timeRegex = /^([01]\d|2[0-3]):([0-5]\d)$/;

    for (const slot of rawSlots) {
      const day = asCleanString(slot?.day, 20);
      const startTime = asCleanString(slot?.startTime, 10);
      const endTime = asCleanString(slot?.endTime, 10);
      const isAvailable = slot?.isAvailable !== false;

      if (!WEEKDAYS.includes(day)) {
        return res.status(400).json({
          success: false,
          message: `Invalid day '${day}'. Must be a weekday name.`,
        });
      }

      if (!timeRegex.test(startTime) || !timeRegex.test(endTime)) {
        return res.status(400).json({
          success: false,
          message: 'startTime and endTime must be in HH:mm 24-hour format.',
        });
      }

      if (parseMinutes(startTime) >= parseMinutes(endTime)) {
        return res.status(400).json({
          success: false,
          message: `Slot on ${day} has startTime (${startTime}) >= endTime (${endTime}).`,
        });
      }

      normalizedSlots.push({ day, startTime, endTime, isAvailable });
    }

    // Check internal overlap among active slots on the same day
    const slotsByDay = new Map();
    for (const slot of normalizedSlots) {
      if (!slot.isAvailable) continue;
      const list = slotsByDay.get(slot.day) || [];
      const newStart = parseMinutes(slot.startTime);
      const newEnd = parseMinutes(slot.endTime);

      for (const existing of list) {
        const exStart = parseMinutes(existing.startTime);
        const exEnd = parseMinutes(existing.endTime);
        if (newStart < exEnd && newEnd > exStart) {
          return res.status(409).json({
            success: false,
            message: `Availability slot conflict on ${slot.day}: ${slot.startTime}-${slot.endTime} overlaps with ${existing.startTime}-${existing.endTime}.`,
          });
        }
      }
      list.push(slot);
      slotsByDay.set(slot.day, list);
    }

    // Ensure new availability does not orphan existing active bookings
    const activeBookings = await Booking.find({
      providerId: req.user._id,
      status: { $in: ['Requested', 'Accepted', 'On the way', 'In Progress'] },
    }).select('trackingNumber slotDate slotTime');

    for (const booking of activeBookings) {
      const bookingDay = getWeekdayFromDate(booking.slotDate);
      const bookingMins = parseMinutes(booking.slotTime);
      const daySlots = slotsByDay.get(bookingDay) || [];

      const stillCovered = daySlots.some(
        (s) => bookingMins >= parseMinutes(s.startTime) && bookingMins < parseMinutes(s.endTime)
      );

      if (!stillCovered && normalizedSlots.length > 0) {
        return res.status(409).json({
          success: false,
          message: `Cannot remove availability covering active booking ${booking.trackingNumber} on ${bookingDay} (${booking.slotDate} at ${booking.slotTime}).`,
        });
      }
    }

    const provider = await User.findByIdAndUpdate(
      req.user._id,
      { 'providerProfile.availabilitySlots': normalizedSlots },
      { new: true, runValidators: true }
    );

    return res.status(200).json({
      success: true,
      message: 'Availability schedule updated successfully.',
      availabilitySlots: provider.providerProfile.availabilitySlots,
    });
  } catch (error) {
    return next(error);
  }
}

export async function verifyProvider(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: 'Invalid provider ID.' });
    }

    const status = asCleanString(req.body.status, 20);
    const rejectionReason = asCleanString(req.body.rejectionReason, 500);

    if (!['verified', 'rejected'].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Verification status must be either 'verified' or 'rejected'.",
      });
    }

    if (status === 'rejected' && !rejectionReason) {
      return res.status(400).json({
        success: false,
        message: 'A rejectionReason is required when rejecting a provider.',
      });
    }

    const provider = await User.findOne({ _id: id, role: 'provider' });
    if (!provider) {
      return res.status(404).json({ success: false, message: 'Provider not found.' });
    }

    provider.providerProfile.verificationStatus = status;
    provider.providerProfile.rejectionReason = status === 'rejected' ? rejectionReason : '';
    await provider.save();

    await createAndEmitNotification({
      recipientId: provider._id,
      title: status === 'verified' ? 'Provider Account Verified' : 'Verification Update',
      message:
        status === 'verified'
          ? 'Congratulations! Your Sahulat provider profile is now verified and visible to customers.'
          : `Your verification request was rejected: ${rejectionReason}`,
      type: 'verification',
    });

    return res.status(200).json({
      success: true,
      message: `Provider has been ${status}.`,
      provider: provider.toSafeJSON(),
    });
  } catch (error) {
    return next(error);
  }
}
