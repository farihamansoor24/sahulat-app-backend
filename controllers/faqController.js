import PolicyFaq, { FAQ_CATEGORIES } from '../models/PolicyFaq.js';
import { asCleanString, escapeRegex, isValidObjectId } from '../utils/sanitize.js';

export async function getFaqs(req, res, next) {
  try {
    const category = asCleanString(req.query.category, 30);
    const search = asCleanString(req.query.search, 120);

    const filter = {};
    if (category && FAQ_CATEGORIES.includes(category)) {
      filter.category = category;
    }

    if (search) {
      const regex = new RegExp(escapeRegex(search), 'i');
      filter.$or = [{ question: regex }, { answer: regex }];
    }

    const faqs = await PolicyFaq.find(filter).sort({ category: 1, order: 1, createdAt: 1 });

    return res.status(200).json({
      success: true,
      count: faqs.length,
      faqs,
    });
  } catch (error) {
    return next(error);
  }
}

export async function createFaq(req, res, next) {
  try {
    const question = asCleanString(req.body.question, 300);
    const answer = asCleanString(req.body.answer, 2000);
    const category = asCleanString(req.body.category, 30);
    const order = Number(req.body.order || 0);

    if (!question || !answer || !FAQ_CATEGORIES.includes(category)) {
      return res.status(400).json({
        success: false,
        message: `Question, answer, and valid category (${FAQ_CATEGORIES.join(', ')}) are required.`,
      });
    }

    const faq = await PolicyFaq.create({
      question,
      answer,
      category,
      order: Number.isNaN(order) ? 0 : order,
    });

    return res.status(201).json({
      success: true,
      faq,
    });
  } catch (error) {
    return next(error);
  }
}

export async function deleteFaq(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: 'Invalid FAQ ID.' });
    }

    const deleted = await PolicyFaq.findByIdAndDelete(id);
    if (!deleted) {
      return res.status(404).json({ success: false, message: 'FAQ not found.' });
    }

    return res.status(200).json({
      success: true,
      message: 'FAQ deleted successfully.',
    });
  } catch (error) {
    return next(error);
  }
}
