import mongoose from 'mongoose';

const serviceSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, 'Service title is required'],
      trim: true,
      minlength: 3,
      maxlength: 140,
    },
    category: {
      type: String,
      required: [true, 'Service category is required'],
      enum: ['Home', 'Health'],
    },
    description: {
      type: String,
      required: [true, 'Service description is required'],
      trim: true,
      maxlength: 2000,
    },
    basePrice: {
      type: Number,
      required: [true, 'Base price is required'],
      min: [1, 'Base price must be greater than 0'],
    },
    durationMinutes: {
      type: Number,
      default: 60,
      min: 15,
      max: 480,
    },
    area: {
      type: String,
      required: [true, 'Service area is required'],
      trim: true,
      maxlength: 120,
    },
    providerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Provider ID is required'],
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  }
);

serviceSchema.index({ category: 1, area: 1, isActive: 1 });
serviceSchema.index({ providerId: 1, isActive: 1 });
serviceSchema.index({ title: 'text', description: 'text', area: 'text' });

const Service = mongoose.model('Service', serviceSchema);
export default Service;
