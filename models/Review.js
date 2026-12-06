import mongoose from 'mongoose';
import User from './User.js';

const reviewSchema = new mongoose.Schema(
  {
    bookingId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Booking',
      required: true,
      unique: true,
    },
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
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
      index: true,
    },
    rating: {
      type: Number,
      required: [true, 'Rating is required'],
      min: 1,
      max: 5,
    },
    comment: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: '',
    },
  },
  {
    timestamps: true,
  }
);

reviewSchema.statics.recalculateProviderRating = async function recalculateProviderRating(providerId) {
  const stats = await this.aggregate([
    { $match: { providerId: new mongoose.Types.ObjectId(providerId) } },
    {
      $group: {
        _id: '$providerId',
        avgRating: { $avg: '$rating' },
        ratingCount: { $sum: 1 },
      },
    },
  ]);

  if (stats.length > 0) {
    await User.findByIdAndUpdate(providerId, {
      'providerProfile.ratingAvg': Math.round(stats[0].avgRating * 100) / 100,
      'providerProfile.ratingCount': stats[0].ratingCount,
    });
  } else {
    await User.findByIdAndUpdate(providerId, {
      'providerProfile.ratingAvg': 0,
      'providerProfile.ratingCount': 0,
    });
  }
};

reviewSchema.post('save', async function updateRatingAfterSave() {
  await this.constructor.recalculateProviderRating(this.providerId);
});

reviewSchema.post('findOneAndDelete', async function updateRatingAfterDelete(doc) {
  if (doc) {
    await doc.constructor.recalculateProviderRating(doc.providerId);
  }
});

const Review = mongoose.model('Review', reviewSchema);
export default Review;
