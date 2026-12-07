import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { Admin } from '../models/Admin.js';

async function cleanup() {
  await mongoose.connect(env.mongoUri);
  console.log('Connected to MongoDB');

  // Find all admins with duplicate emails
  const duplicates = await Admin.aggregate([
    { $group: { _id: '$email', count: { $sum: 1 }, ids: { $push: '$_id' } } },
    { $match: { count: { $gt: 1 } } }
  ]);

  if (duplicates.length === 0) {
    console.log('No duplicate admins found');
    await mongoose.disconnect();
    return;
  }

  for (const dup of duplicates) {
    console.log(`Found duplicate email: ${dup._id} (${dup.count} records)`);
    console.log('IDs:', dup.ids.map(id => id.toString()));

    // Keep the one with lastLoginAt (most recently used), delete others
    const admins = await Admin.find({ _id: { $in: dup.ids } }).sort({ lastLoginAt: -1 });
    const toKeep = admins[0];
    const toDelete = admins.slice(1);

    console.log(`Keeping: ${toKeep._id} (lastLoginAt: ${toKeep.lastLoginAt})`);

    for (const admin of toDelete) {
      console.log(`Deleting: ${admin._id}`);
      await Admin.findByIdAndDelete(admin._id);
    }
  }

  console.log('Cleanup complete');
  await mongoose.disconnect();
}

cleanup().catch(err => {
  console.error('Cleanup failed:', err);
  process.exit(1);
});