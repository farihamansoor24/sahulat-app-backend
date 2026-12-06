import dotenv from 'dotenv';
import mongoose from 'mongoose';
import path from 'path';
import { fileURLToPath } from 'url';
import connectDB from '../config/db.js';
import Booking from '../models/Booking.js';
import Counter from '../models/Counter.js';
import Notification from '../models/Notification.js';
import PolicyFaq from '../models/PolicyFaq.js';
import Review from '../models/Review.js';
import Service from '../models/Service.js';
import User from '../models/User.js';
import WalletTransaction from '../models/WalletTransaction.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, '..', '.env') });

const STANDARD_WEEKDAYS = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

function buildSlots(startTime, endTime) {
  return STANDARD_WEEKDAYS.map((day) => ({
    day,
    startTime,
    endTime,
    isAvailable: true,
  }));
}

async function seedDatabase() {
  await connectDB();

  console.log('Clearing existing Sahulat collections...');
  await Promise.all([
    User.deleteMany({}),
    Service.deleteMany({}),
    Booking.deleteMany({}),
    Counter.deleteMany({}),
    WalletTransaction.deleteMany({}),
    Review.deleteMany({}),
    Notification.deleteMany({}),
    PolicyFaq.deleteMany({}),
  ]);

  console.log('Seeding Users (Admin, Verified Providers, Pending Provider, Customers)...');
  const admin = await User.create({
    name: 'Zainab Tariq (Admin)',
    email: 'admin@sahulat.pk',
    password: 'Admin@123',
    role: 'admin',
    phone: '+92-300-1110001',
    area: 'PECHS, Karachi',
    walletBalance: 0,
  });

  const verifiedHomeProvider = await User.create({
    name: 'Ustad Kamran Raza',
    email: 'provider@sahulat.pk',
    password: 'Provider@123',
    role: 'provider',
    phone: '+92-300-2220001',
    area: 'Clifton, Karachi',
    walletBalance: 12500,
    providerProfile: {
      category: 'Home',
      experienceYears: 8,
      bio: 'Certified master electrician, inverter & UPS technician, and AC servicing specialist serving Clifton and DHA.',
      documentUrls: ['https://res.cloudinary.com/demo/image/upload/v1/sahulat-cnic-kamran.jpg'],
      verificationStatus: 'verified',
      ratingAvg: 0,
      ratingCount: 0,
      availabilitySlots: buildSlots('09:00', '19:00'),
    },
  });

  const verifiedHealthProvider = await User.create({
    name: 'Dr. Ayesha Siddiqui',
    email: 'dr.ayesha@sahulat.pk',
    password: 'Provider@123',
    role: 'provider',
    phone: '+92-321-3330002',
    area: 'Gulshan-e-Iqbal, Karachi',
    walletBalance: 18000,
    providerProfile: {
      category: 'Health',
      experienceYears: 6,
      bio: 'PMC-licensed General Physician & home physiotherapy consultant providing doorstep clinical checkups and elderly care.',
      documentUrls: ['https://res.cloudinary.com/demo/image/upload/v1/sahulat-pmc-ayesha.jpg'],
      verificationStatus: 'verified',
      ratingAvg: 0,
      ratingCount: 0,
      availabilitySlots: buildSlots('10:00', '20:00'),
    },
  });

  const pendingProvider = await User.create({
    name: 'Bilal Ahmed Plumbing',
    email: 'pending.provider@sahulat.pk',
    password: 'Provider@123',
    role: 'provider',
    phone: '+92-333-4440003',
    area: 'Saddar, Karachi',
    walletBalance: 5000,
    providerProfile: {
      category: 'Home',
      experienceYears: 4,
      bio: 'Residential plumbing, water motor repair, and bathroom fitting specialist awaiting document verification.',
      documentUrls: ['https://res.cloudinary.com/demo/image/upload/v1/sahulat-cnic-bilal.jpg'],
      verificationStatus: 'pending',
      ratingAvg: 0,
      ratingCount: 0,
      availabilitySlots: buildSlots('09:00', '17:00'),
    },
  });

  const customer1 = await User.create({
    name: 'Hira Mansoor',
    email: 'customer@sahulat.pk',
    password: 'Customer@123',
    role: 'customer',
    phone: '+92-301-5550001',
    area: 'Clifton, Karachi',
    walletBalance: 5000,
  });

  const customer2 = await User.create({
    name: 'Sana Khan',
    email: 'sana.khan@sahulat.pk',
    password: 'Customer@123',
    role: 'customer',
    phone: '+92-345-6660002',
    area: 'Gulshan-e-Iqbal, Karachi',
    walletBalance: 8500,
  });

  console.log('Seeding Home & Health Services...');
  const services = await Service.insertMany([
    {
      title: 'Split AC Deep Cleaning & Gas Refill Check',
      category: 'Home',
      description:
        'Complete indoor/outdoor unit jet wash, filter sanitization, drain line clearing, and cooling pressure diagnostic.',
      basePrice: 2500,
      durationMinutes: 90,
      area: 'Clifton, Karachi',
      providerId: verifiedHomeProvider._id,
      isActive: true,
    },
    {
      title: 'UPS & Home Electrical Wiring Inspection',
      category: 'Home',
      description:
        'Breaker box diagnostics, UPS battery terminal servicing, and socket load balancing for safe household power.',
      basePrice: 1800,
      durationMinutes: 60,
      area: 'DHA Phase 6, Karachi',
      providerId: verifiedHomeProvider._id,
      isActive: true,
    },
    {
      title: 'Home General Physician Visit & Vitals Check',
      category: 'Health',
      description:
        'Doorstep consultation with blood pressure, blood glucose, pulse oximetry screening, and prescription care plan.',
      basePrice: 3000,
      durationMinutes: 45,
      area: 'Gulshan-e-Iqbal, Karachi',
      providerId: verifiedHealthProvider._id,
      isActive: true,
    },
    {
      title: 'Post-Op Physiotherapy & Mobility Session',
      category: 'Health',
      description:
        'Guided 60-minute home physiotherapy session tailored for joint recovery, back pain relief, and senior mobility.',
      basePrice: 3500,
      durationMinutes: 60,
      area: 'Bahadurabad, Karachi',
      providerId: verifiedHealthProvider._id,
      isActive: true,
    },
  ]);

  const [acService, electricalService, doctorService, physioService] = services;

  console.log('Seeding Bookings with append-only statusHistory...');
  const booking1 = await Booking.create({
    customerId: customer1._id,
    providerId: verifiedHomeProvider._id,
    serviceId: acService._id,
    category: 'Home',
    area: 'Clifton, Karachi',
    address: 'House 14-B, Block 4, Clifton, Karachi',
    slotDate: '2026-11-28',
    slotTime: '11:00',
    amount: acService.basePrice,
    notes: 'Master bedroom split AC making slight rattling noise.',
    status: 'Completed',
    paymentStatus: 'Paid',
    statusHistory: [
      {
        status: 'Requested',
        updatedBy: customer1._id,
        note: 'Booking requested by customer',
        changedAt: new Date('2026-11-27T10:00:00Z'),
      },
      {
        status: 'Accepted',
        updatedBy: verifiedHomeProvider._id,
        note: 'Provider accepted the job',
        changedAt: new Date('2026-11-27T10:30:00Z'),
      },
      {
        status: 'On the way',
        updatedBy: verifiedHomeProvider._id,
        note: 'Technician en route to Clifton Block 4',
        changedAt: new Date('2026-11-28T10:40:00Z'),
      },
      {
        status: 'In Progress',
        updatedBy: verifiedHomeProvider._id,
        note: 'Coil wash and pressure inspection started',
        changedAt: new Date('2026-11-28T11:05:00Z'),
      },
      {
        status: 'Completed',
        updatedBy: verifiedHomeProvider._id,
        note: 'AC serviced and cooling verified at 16C',
        changedAt: new Date('2026-11-28T12:25:00Z'),
      },
    ],
  });

  const booking2 = await Booking.create({
    customerId: customer2._id,
    providerId: verifiedHealthProvider._id,
    serviceId: doctorService._id,
    category: 'Health',
    area: 'Gulshan-e-Iqbal, Karachi',
    address: 'Apartment 302, Al-Noor Heights, Block 13-D, Gulshan-e-Iqbal',
    slotDate: '2026-12-06',
    slotTime: '14:00',
    amount: doctorService.basePrice,
    notes: 'Elderly parent fever and blood pressure follow-up.',
    status: 'In Progress',
    paymentStatus: 'Paid',
    statusHistory: [
      {
        status: 'Requested',
        updatedBy: customer2._id,
        note: 'Booking requested by customer',
        changedAt: new Date('2026-12-05T09:00:00Z'),
      },
      {
        status: 'Accepted',
        updatedBy: verifiedHealthProvider._id,
        note: 'Doctor confirmed home visit slot',
        changedAt: new Date('2026-12-05T09:20:00Z'),
      },
      {
        status: 'On the way',
        updatedBy: verifiedHealthProvider._id,
        note: 'Doctor departed for Gulshan Block 13-D',
        changedAt: new Date('2026-12-06T13:35:00Z'),
      },
      {
        status: 'In Progress',
        updatedBy: verifiedHealthProvider._id,
        note: 'Clinical examination underway',
        changedAt: new Date('2026-12-06T14:00:00Z'),
      },
    ],
  });

  const booking3 = await Booking.create({
    customerId: customer1._id,
    providerId: verifiedHomeProvider._id,
    serviceId: electricalService._id,
    category: 'Home',
    area: 'DHA Phase 6, Karachi',
    address: 'Lane 5, Bukhari Commercial, DHA Phase 6, Karachi',
    slotDate: '2026-12-08',
    slotTime: '16:00',
    amount: electricalService.basePrice,
    notes: 'UPS changeover switch sparks intermittently.',
    status: 'Accepted',
    paymentStatus: 'Unpaid',
    statusHistory: [
      {
        status: 'Requested',
        updatedBy: customer1._id,
        note: 'Booking requested by customer',
        changedAt: new Date('2026-12-05T12:00:00Z'),
      },
      {
        status: 'Accepted',
        updatedBy: verifiedHomeProvider._id,
        note: 'Confirmed availability for Dec 8 at 16:00',
        changedAt: new Date('2026-12-05T12:45:00Z'),
      },
    ],
  });

  const booking4 = await Booking.create({
    customerId: customer2._id,
    providerId: verifiedHealthProvider._id,
    serviceId: physioService._id,
    category: 'Health',
    area: 'Bahadurabad, Karachi',
    address: 'House 22, Street 3, Bahadurabad, Karachi',
    slotDate: '2026-12-09',
    slotTime: '11:00',
    amount: physioService.basePrice,
    notes: 'Knee rehabilitation session.',
    status: 'Requested',
    paymentStatus: 'Unpaid',
    statusHistory: [
      {
        status: 'Requested',
        updatedBy: customer2._id,
        note: 'Booking requested by customer',
        changedAt: new Date('2026-12-05T15:00:00Z'),
      },
    ],
  });

  console.log('Seeding Wallet Transactions...');
  await WalletTransaction.insertMany([
    {
      idempotencyKey: 'seed-topup-customer1',
      userId: customer1._id,
      bookingId: null,
      amount: 5000,
      type: 'credit',
      receiptCode: 'RCP-2026-SEED01',
      status: 'completed',
      description: 'Initial Sahulat Wallet welcome credit',
    },
    {
      idempotencyKey: 'seed-pay-booking1',
      userId: customer1._id,
      bookingId: booking1._id,
      amount: booking1.amount,
      type: 'debit',
      receiptCode: 'RCP-2026-SEED02',
      status: 'completed',
      description: `Payment for booking ${booking1.trackingNumber}`,
    },
    {
      idempotencyKey: 'seed-pay-booking1-provider',
      userId: verifiedHomeProvider._id,
      bookingId: booking1._id,
      amount: booking1.amount,
      type: 'credit',
      receiptCode: 'RCP-2026-SEED03',
      status: 'completed',
      description: `Earnings from booking ${booking1.trackingNumber}`,
    },
    {
      idempotencyKey: 'seed-pay-booking2',
      userId: customer2._id,
      bookingId: booking2._id,
      amount: booking2.amount,
      type: 'debit',
      receiptCode: 'RCP-2026-SEED04',
      status: 'completed',
      description: `Payment for booking ${booking2.trackingNumber}`,
    },
    {
      idempotencyKey: 'seed-pay-booking2-provider',
      userId: verifiedHealthProvider._id,
      bookingId: booking2._id,
      amount: booking2.amount,
      type: 'credit',
      receiptCode: 'RCP-2026-SEED05',
      status: 'completed',
      description: `Earnings from booking ${booking2.trackingNumber}`,
    },
  ]);

  console.log('Seeding Reviews...');
  await Review.create({
    bookingId: booking1._id,
    customerId: customer1._id,
    providerId: verifiedHomeProvider._id,
    serviceId: acService._id,
    rating: 5,
    comment: 'Arrived right on time, thoroughly cleaned the AC unit, and left zero mess.',
  });

  console.log('Seeding Notifications...');
  await Notification.insertMany([
    {
      recipientId: customer1._id,
      title: 'Booking Completed',
      message: `Your booking ${booking1.trackingNumber} has been completed. Thank you for using Sahulat!`,
      bookingId: booking1._id,
      type: 'booking',
      isRead: true,
    },
    {
      recipientId: customer1._id,
      title: 'Booking Accepted',
      message: `Ustad Kamran Raza accepted your booking ${booking3.trackingNumber}.`,
      bookingId: booking3._id,
      type: 'booking',
      isRead: false,
    },
    {
      recipientId: verifiedHealthProvider._id,
      title: 'New Job Alert',
      message: `Sana Khan requested ${physioService.title} (${booking4.trackingNumber}).`,
      bookingId: booking4._id,
      type: 'booking',
      isRead: false,
    },
    {
      recipientId: admin._id,
      title: 'Provider Verification Pending',
      message: `${pendingProvider.name} is awaiting document verification.`,
      type: 'verification',
      isRead: false,
    },
  ]);

  console.log('Seeding Policy FAQs...');
  await PolicyFaq.insertMany([
    {
      question: 'What is Sahulat Services Platform?',
      answer:
        'Sahulat connects households with background-verified Home maintenance technicians and PMC-licensed Health professionals for safe doorstep appointments.',
      category: 'General',
      order: 1,
    },
    {
      question: 'How do I track my active service booking?',
      answer:
        'Use your unique tracking number (e.g., SH-2026-0001) on the public Track Booking page or inside your Customer Dashboard to view live status milestones.',
      category: 'Booking',
      order: 1,
    },
    {
      question: 'Can I cancel a booking after placing it?',
      answer:
        'Yes. Customers can cancel a booking while its status is Requested or Accepted without penalty.',
      category: 'Booking',
      order: 2,
    },
    {
      question: 'How does Sahulat Wallet prevent duplicate charges?',
      answer:
        'Every Sahulat Wallet payment requires a unique Idempotency-Key header. Retrying a request with the same key safely replays the original receipt without charging twice.',
      category: 'Wallet',
      order: 1,
    },
    {
      question: 'How do service providers become verified on Sahulat?',
      answer:
        'Providers submit their CNIC, trade or medical license, experience details, and availability schedule during onboarding. Our Admin team reviews and verifies credentials before listing.',
      category: 'Provider',
      order: 1,
    },
    {
      question: 'What safety measures apply to Health and Home visits?',
      answer:
        'Only verified providers appear in the public catalog, every visit has an immutable audit trail, and both parties receive instant notifications at each arrival milestone.',
      category: 'Safety',
      order: 1,
    },
  ]);

  console.log('Seed completed successfully!');
  console.log('Demo Credentials:');
  console.log('  Admin:            admin@sahulat.pk / Admin@123');
  console.log('  Verified Home:    provider@sahulat.pk / Provider@123');
  console.log('  Verified Health:  dr.ayesha@sahulat.pk / Provider@123');
  console.log('  Pending Provider: pending.provider@sahulat.pk / Provider@123');
  console.log('  Customer 1:       customer@sahulat.pk / Customer@123');
  console.log('  Customer 2:       sana.khan@sahulat.pk / Customer@123');

  await mongoose.connection.close();
}

seedDatabase().catch(async (error) => {
  console.error('Seed failed:', error);
  await mongoose.connection.close();
  process.exit(1);
});
