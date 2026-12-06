import mongoose from 'mongoose';
import Counter from './Counter.js';

export const BOOKING_STATUSES = [
  'Requested',
  'Accepted',
  'On the way',
  'In Progress',
  'Completed',
  'Cancelled',
];

export const PAYMENT_STATUSES = ['Unpaid', 'Paid'];

const statusHistorySchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: BOOKING_STATUSES,
      required: true,
      immutable: true,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      immutable: true,
    },
    note: {
      type: String,
      trim: true,
      maxlength: 400,
      default: '',
      immutable: true,
    },
    changedAt: {
      type: Date,
      default: Date.now,
      immutable: true,
    },
  },
  { _id: true }
);

const bookingSchema = new mongoose.Schema(
  {
    trackingNumber: {
      type: String,
      unique: true,
      index: true,
    },
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    providerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    serviceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Service',
      required: true,
    },
    category: {
      type: String,
      enum: ['Home', 'Health'],
      required: true,
    },
    area: {
      type: String,
      required: true,
      trim: true,
    },
    address: {
      type: String,
      required: [true, 'Service address is required'],
      trim: true,
      maxlength: 300,
    },
    slotDate: {
      type: String,
      required: [true, 'Slot date is required'],
      match: [/^\d{4}-\d{2}-\d{2}$/, 'slotDate must be YYYY-MM-DD'],
    },
    slotTime: {
      type: String,
      required: [true, 'Slot time is required'],
      match: [/^([01]\d|2[0-3]):([0-5]\d)$/, 'slotTime must be HH:mm'],
    },
    amount: {
      type: Number,
      required: true,
      min: 0,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    status: {
      type: String,
      enum: BOOKING_STATUSES,
      default: 'Requested',
      index: true,
    },
    paymentStatus: {
      type: String,
      enum: PAYMENT_STATUSES,
      default: 'Unpaid',
    },
    statusHistory: {
      type: [statusHistorySchema],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

bookingSchema.index({ providerId: 1, slotDate: 1, slotTime: 1 });
bookingSchema.index({ category: 1, area: 1, status: 1 });

// Generate sequential SH-2026-0001 tracking number on creation
bookingSchema.pre('validate', async function assignTrackingNumber(next) {
  if (this.isNew && !this.trackingNumber) {
    const seq = await Counter.getNextSequence('booking_2026');
    const padded = String(seq).padStart(4, '0');
    this.trackingNumber = `SH-2026-${padded}`;
  }
  next();
});

// Enforce append-only immutability on statusHistory during document saves
bookingSchema.pre('save', async function enforceAppendOnlyHistory(next) {
  if (this.isNew) {
    if (!this.statusHistory || this.statusHistory.length === 0) {
      this.statusHistory = [
        {
          status: this.status,
          updatedBy: this.customerId,
          note: 'Booking created',
          changedAt: new Date(),
        },
      ];
    }
    return next();
  }

  if (!this.isModified('statusHistory')) {
    return next();
  }

  const original = await this.constructor
    .findById(this._id)
    .select('statusHistory')
    .lean();

  if (!original) {
    return next();
  }

  const prevHistory = original.statusHistory || [];
  const nextHistory = this.statusHistory || [];

  if (nextHistory.length < prevHistory.length) {
    return next(
      new Error('statusHistory is append-only: existing history entries cannot be deleted.')
    );
  }

  for (let i = 0; i < prevHistory.length; i += 1) {
    const prevEntry = prevHistory[i];
    const currEntry = nextHistory[i];

    const sameId = String(prevEntry._id) === String(currEntry._id);
    const sameStatus = prevEntry.status === currEntry.status;
    const sameUpdater = String(prevEntry.updatedBy) === String(currEntry.updatedBy);
    const sameNote = (prevEntry.note || '') === (currEntry.note || '');
    const sameTimestamp =
      new Date(prevEntry.changedAt).getTime() === new Date(currEntry.changedAt).getTime();

    if (!sameId || !sameStatus || !sameUpdater || !sameNote || !sameTimestamp) {
      return next(
        new Error('statusHistory is append-only: existing history entries cannot be modified.')
      );
    }
  }

  return next();
});

// Block query-level edits/deletes on statusHistory entries
function guardHistoryQueryUpdate(next) {
  const update = this.getUpdate() || {};
  const forbiddenOperators = ['$set', '$unset', '$pull', '$pullAll', '$pop', '$rename'];

  for (const op of forbiddenOperators) {
    if (update[op]) {
      const keys = Object.keys(update[op]);
      const touchesHistory = keys.some(
        (key) => key === 'statusHistory' || key.startsWith('statusHistory.')
      );
      if (touchesHistory) {
        return next(
          new Error('statusHistory is append-only: direct modification or deletion is forbidden.')
        );
      }
    }
  }

  if (Object.prototype.hasOwnProperty.call(update, 'statusHistory')) {
    return next(
      new Error('statusHistory is append-only: replacing statusHistory directly is forbidden.')
    );
  }

  return next();
}

bookingSchema.pre('findOneAndUpdate', guardHistoryQueryUpdate);
bookingSchema.pre('updateOne', guardHistoryQueryUpdate);
bookingSchema.pre('updateMany', guardHistoryQueryUpdate);

const Booking = mongoose.model('Booking', bookingSchema);
export default Booking;
