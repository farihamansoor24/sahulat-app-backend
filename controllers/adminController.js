import Booking from '../models/Booking.js';
import Service from '../models/Service.js';
import User from '../models/User.js';
import { seedMissingDemoData } from '../seed/seedData.js';
import { asCleanString, escapeCsvCell, escapeRegex } from '../utils/sanitize.js';

export async function seedDemoData(req, res, next) {
  try {
    const stats = await seedMissingDemoData({ currentAdminId: req.user._id });
    const totalCreated =
      stats.usersCreated + stats.servicesCreated + stats.bookingsCreated + stats.faqsCreated;

    return res.status(200).json({
      success: true,
      message:
        totalCreated > 0
          ? `Sample data loaded into MongoDB (${stats.usersCreated} users, ${stats.servicesCreated} services, ${stats.bookingsCreated} bookings, ${stats.faqsCreated} FAQs).`
          : 'Sample data is already present in MongoDB.',
      stats,
    });
  } catch (error) {
    return next(error);
  }
}

export async function getAdminOverview(req, res, next) {
  try {
    const status = asCleanString(req.query.status, 30);
    const category = asCleanString(req.query.category, 20);
    const area = asCleanString(req.query.area, 120);
    const startDate = asCleanString(req.query.startDate, 20);
    const endDate = asCleanString(req.query.endDate, 20);
    const exportType = asCleanString(req.query.export || req.query.format, 10).toLowerCase();

    const bookingFilter = {};
    if (status) bookingFilter.status = status;
    if (category && ['Home', 'Health'].includes(category)) bookingFilter.category = category;
    if (area) bookingFilter.area = { $regex: escapeRegex(area), $options: 'i' };

    if (startDate || endDate) {
      bookingFilter.slotDate = {};
      if (/^\d{4}-\d{2}-\d{2}$/.test(startDate)) bookingFilter.slotDate.$gte = startDate;
      if (/^\d{4}-\d{2}-\d{2}$/.test(endDate)) bookingFilter.slotDate.$lte = endDate;
      if (Object.keys(bookingFilter.slotDate).length === 0) delete bookingFilter.slotDate;
    }

    const bookings = await Booking.find(bookingFilter)
      .populate('customerId', 'name email area')
      .populate('providerId', 'name email area providerProfile.category')
      .populate('serviceId', 'title category basePrice')
      .sort({ createdAt: -1 });

    // CSV export mode
    if (exportType === 'csv') {
      const headers = [
        'Tracking Number',
        'Category',
        'Service Title',
        'Customer Name',
        'Customer Email',
        'Provider Name',
        'Area',
        'Slot Date',
        'Slot Time',
        'Amount (PKR)',
        'Status',
        'Payment Status',
        'Created At',
      ];

      const rows = bookings.map((b) =>
        [
          b.trackingNumber,
          b.category,
          b.serviceId?.title || '',
          b.customerId?.name || '',
          b.customerId?.email || '',
          b.providerId?.name || '',
          b.area,
          b.slotDate,
          b.slotTime,
          b.amount,
          b.status,
          b.paymentStatus,
          b.createdAt ? new Date(b.createdAt).toISOString() : '',
        ]
          .map(escapeCsvCell)
          .join(',')
      );

      const csvContent = [headers.map(escapeCsvCell).join(','), ...rows].join('\n');

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="sahulat-bookings-report.csv"'
      );
      return res.status(200).send(csvContent);
    }

    // Aggregate analytics across filtered bookings & platform totals
    const [
      revenueAgg,
      countsByStatus,
      countsByCategory,
      countsByArea,
      pendingProviders,
      verifiedProviders,
      totalCustomers,
      totalServices,
    ] = await Promise.all([
      Booking.aggregate([
        { $match: { ...bookingFilter, paymentStatus: 'Paid' } },
        { $group: { _id: null, totalRevenue: { $sum: '$amount' }, paidCount: { $sum: 1 } } },
      ]),
      Booking.aggregate([
        { $match: bookingFilter },
        { $group: { _id: '$status', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
      ]),
      Booking.aggregate([
        { $match: bookingFilter },
        {
          $group: {
            _id: '$category',
            count: { $sum: 1 },
            revenue: {
              $sum: { $cond: [{ $eq: ['$paymentStatus', 'Paid'] }, '$amount', 0] },
            },
          },
        },
        { $sort: { count: -1 } },
      ]),
      Booking.aggregate([
        { $match: bookingFilter },
        {
          $group: {
            _id: '$area',
            count: { $sum: 1 },
            revenue: {
              $sum: { $cond: [{ $eq: ['$paymentStatus', 'Paid'] }, '$amount', 0] },
            },
          },
        },
        { $sort: { count: -1 } },
      ]),
      User.countDocuments({ role: 'provider', 'providerProfile.verificationStatus': 'pending' }),
      User.countDocuments({ role: 'provider', 'providerProfile.verificationStatus': 'verified' }),
      User.countDocuments({ role: 'customer' }),
      Service.countDocuments({ isActive: true }),
    ]);

    const totalRevenue = revenueAgg[0]?.totalRevenue || 0;
    const paidBookings = revenueAgg[0]?.paidCount || 0;
    const completedBookings =
      countsByStatus.find((item) => item._id === 'Completed')?.count || 0;

    return res.status(200).json({
      success: true,
      summary: {
        totalRevenue,
        paidBookings,
        totalBookings: bookings.length,
        completedBookings,
        pendingProviders,
        verifiedProviders,
        totalCustomers,
        totalServices,
      },
      countsByStatus: countsByStatus.map((item) => ({ status: item._id, count: item.count })),
      countsByCategory: countsByCategory.map((item) => ({
        category: item._id,
        count: item.count,
        revenue: item.revenue,
      })),
      countsByArea: countsByArea.map((item) => ({
        area: item._id,
        count: item.count,
        revenue: item.revenue,
      })),
      bookings,
    });
  } catch (error) {
    return next(error);
  }
}
