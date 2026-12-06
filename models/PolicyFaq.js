import mongoose from 'mongoose';

export const FAQ_CATEGORIES = ['General', 'Booking', 'Wallet', 'Provider', 'Safety'];

const policyFaqSchema = new mongoose.Schema(
  {
    question: {
      type: String,
      required: [true, 'FAQ question is required'],
      trim: true,
      maxlength: 300,
    },
    answer: {
      type: String,
      required: [true, 'FAQ answer is required'],
      trim: true,
      maxlength: 2000,
    },
    category: {
      type: String,
      enum: FAQ_CATEGORIES,
      required: [true, 'FAQ category is required'],
      index: true,
    },
    order: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
  }
);

const PolicyFaq = mongoose.model('PolicyFaq', policyFaqSchema);
export default PolicyFaq;
