import { initDatabase } from './database.js';
import { seedInitialData, bulkSeedOrders } from './seed.js';

initDatabase();
seedInitialData();

const count = Number(process.argv[2] || 100000);
console.log(`Seeding ${count.toLocaleString('en-IN')} orders to benchmark lakh-scale performance...`);
const result = bulkSeedOrders(count);
console.log(
  `Done! Inserted ${result.inserted.toLocaleString('en-IN')} orders in ${result.durationMs}ms. Total orders in DB: ${result.totalOrders.toLocaleString('en-IN')}`
);
