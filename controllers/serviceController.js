import Service from '../models/Service.js';
import User from '../models/User.js';
import { asCleanString, escapeRegex, isValidObjectId } from '../utils/sanitize.js';

export async function getServices(req, res, next) {
  try {
    const category = asCleanString(req.query.category, 20);
    const area = asCleanString(req.query.area, 120);
    const search = asCleanString(req.query.search, 120);
    const providerId = asCleanString(req.query.providerId, 64);
    const minPrice = req.query.minPrice ? Number(req.query.minPrice) : null;
    const maxPrice = req.query.maxPrice ? Number(req.query.maxPrice) : null;
    const includeInactive = req.query.includeInactive === 'true' && req.user?.role === 'admin';

    const filter = {};
    if (!includeInactive) {
      filter.isActive = true;
    }

    if (category && ['Home', 'Health'].includes(category)) {
      filter.category = category;
    }

    if (area) {
      filter.area = { $regex: escapeRegex(area), $options: 'i' };
    }

    if (providerId) {
      if (!isValidObjectId(providerId)) {
        return res.status(400).json({ success: false, message: 'Invalid providerId filter.' });
      }
      filter.providerId = providerId;
    }

    if (minPrice !== null && !Number.isNaN(minPrice)) {
      filter.basePrice = { ...(filter.basePrice || {}), $gte: minPrice };
    }
    if (maxPrice !== null && !Number.isNaN(maxPrice)) {
      filter.basePrice = { ...(filter.basePrice || {}), $lte: maxPrice };
    }

    if (search) {
      const regex = new RegExp(escapeRegex(search), 'i');
      filter.$or = [{ title: regex }, { description: regex }, { area: regex }];
    }

    // By default, only expose services belonging to verified providers
    if (req.user?.role !== 'admin') {
      const verifiedProviders = await User.find({
        role: 'provider',
        'providerProfile.verificationStatus': 'verified',
      }).select('_id');
      const verifiedIds = verifiedProviders.map((p) => p._id);

      if (filter.providerId) {
        const isAllowed = verifiedIds.some((id) => String(id) === String(filter.providerId));
        if (!isAllowed && String(req.user?._id) !== String(filter.providerId)) {
          return res.status(200).json({ success: true, count: 0, services: [] });
        }
      } else {
        filter.providerId = { $in: verifiedIds };
      }
    }

    const services = await Service.find(filter)
      .populate('providerId', 'name area providerProfile.ratingAvg providerProfile.ratingCount providerProfile.verificationStatus providerProfile.category')
      .sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: services.length,
      services,
    });
  } catch (error) {
    return next(error);
  }
}

export async function getServiceById(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: 'Invalid service ID.' });
    }

    const service = await Service.findById(id).populate(
      'providerId',
      'name area phone providerProfile'
    );

    if (!service) {
      return res.status(404).json({ success: false, message: 'Service not found.' });
    }

    return res.status(200).json({
      success: true,
      service,
    });
  } catch (error) {
    return next(error);
  }
}

export async function createService(req, res, next) {
  try {
    const title = asCleanString(req.body.title, 140);
    const category = asCleanString(req.body.category, 20);
    const description = asCleanString(req.body.description, 2000);
    const area = asCleanString(req.body.area, 120) || req.user.area;
    const basePrice = Number(req.body.basePrice);
    const durationMinutes = Number(req.body.durationMinutes || 60);

    if (!title || !['Home', 'Health'].includes(category) || !description) {
      return res.status(400).json({
        success: false,
        message: 'Title, valid category (Home or Health), and description are required.',
      });
    }

    if (Number.isNaN(basePrice) || basePrice <= 0) {
      return res.status(400).json({
        success: false,
        message: 'basePrice must be a positive number.',
      });
    }

    let targetProviderId = req.user._id;
    if (req.user.role === 'admin' && req.body.providerId) {
      if (!isValidObjectId(req.body.providerId)) {
        return res.status(400).json({ success: false, message: 'Invalid providerId.' });
      }
      targetProviderId = req.body.providerId;
    }

    const provider = await User.findOne({ _id: targetProviderId, role: 'provider' });
    if (!provider) {
      return res.status(404).json({ success: false, message: 'Provider account not found.' });
    }

    if (
      req.user.role !== 'admin' &&
      provider.providerProfile?.verificationStatus !== 'verified'
    ) {
      return res.status(403).json({
        success: false,
        message: 'Only verified providers can publish services.',
      });
    }

    const service = await Service.create({
      title,
      category,
      description,
      basePrice,
      durationMinutes: Number.isNaN(durationMinutes) ? 60 : durationMinutes,
      area,
      providerId: provider._id,
    });

    return res.status(201).json({
      success: true,
      message: 'Service created successfully.',
      service,
    });
  } catch (error) {
    return next(error);
  }
}

export async function updateService(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: 'Invalid service ID.' });
    }

    const service = await Service.findById(id);
    if (!service) {
      return res.status(404).json({ success: false, message: 'Service not found.' });
    }

    if (req.user.role !== 'admin' && String(service.providerId) !== String(req.user._id)) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: you can only update your own services.',
      });
    }

    if (req.body.title !== undefined) service.title = asCleanString(req.body.title, 140);
    if (req.body.description !== undefined)
      service.description = asCleanString(req.body.description, 2000);
    if (req.body.area !== undefined) service.area = asCleanString(req.body.area, 120);
    if (req.body.category !== undefined && ['Home', 'Health'].includes(req.body.category)) {
      service.category = req.body.category;
    }
    if (req.body.basePrice !== undefined) {
      const price = Number(req.body.basePrice);
      if (Number.isNaN(price) || price <= 0) {
        return res.status(400).json({ success: false, message: 'Invalid basePrice.' });
      }
      service.basePrice = price;
    }
    if (req.body.durationMinutes !== undefined) {
      service.durationMinutes = Number(req.body.durationMinutes);
    }
    if (req.body.isActive !== undefined) {
      service.isActive = Boolean(req.body.isActive);
    }

    await service.save();

    return res.status(200).json({
      success: true,
      message: 'Service updated successfully.',
      service,
    });
  } catch (error) {
    return next(error);
  }
}

export async function deleteService(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: 'Invalid service ID.' });
    }

    const service = await Service.findById(id);
    if (!service) {
      return res.status(404).json({ success: false, message: 'Service not found.' });
    }

    if (req.user.role !== 'admin' && String(service.providerId) !== String(req.user._id)) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: you can only delete your own services.',
      });
    }

    await service.deleteOne();

    return res.status(200).json({
      success: true,
      message: 'Service deleted successfully.',
    });
  } catch (error) {
    return next(error);
  }
}
