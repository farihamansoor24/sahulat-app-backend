import dotenv from 'dotenv';
import mongoose from 'mongoose';
import path from 'path';
import { fileURLToPath } from 'url';
import connectDB from '../config/db.js';
import { resetAndSeedAll } from './seedData.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, '..', '.env') });

async function seedDatabase() {
  await connectDB();

  console.log('Resetting and seeding Sahulat collections...');
  const stats = await resetAndSeedAll();

  console.log('Seed completed successfully!', stats);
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
