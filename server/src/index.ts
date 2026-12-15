import dotenv from 'dotenv';
import path from 'node:path';
import express from 'express';
import cors from 'cors';

// Load server/.env first, then fallback to workspace root .env
dotenv.config();
dotenv.config({ path: path.resolve(process.cwd(), '../.env') });
import { initDatabase } from './db/database.js';
import { seedInitialData } from './db/seed.js';
import { ordersRouter } from './routes/orders.routes.js';
import { agentsRouter } from './routes/agents.routes.js';
import { alertsRouter } from './routes/alerts.routes.js';
import { whatsappRouter } from './routes/whatsapp.routes.js';
import { businessRouter } from './routes/business.routes.js';

initDatabase();
seedInitialData();

const app = express();
app.use(cors());
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'Shakthi Waters Automation API', timestamp: new Date().toISOString() });
});

app.use('/api/orders', ordersRouter);
app.use('/api/agents', agentsRouter);
app.use('/api/alerts', alertsRouter);
app.use('/api/whatsapp', whatsappRouter);
app.use('/api', businessRouter);

const PORT = Number(process.env.PORT || 4000);
app.listen(PORT, () => {
  console.log(`Shakthi Waters API listening on http://localhost:${PORT}`);
});
