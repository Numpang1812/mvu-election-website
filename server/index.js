import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { initDatabase, DB_MODE } from './db.js';
import electionRoutes from './routes/election.js';
import adminRoutes from './routes/admin.js';

const app = express();
const PORT = Number(process.env.PORT || 3001);

app.use(
  helmet({
    contentSecurityPolicy: false, // Allows Google Fonts & data-URI candidate photos cleanly
    crossOriginEmbedderPolicy: false,
  })
);
app.use(cors());
app.use(express.json({ limit: '4mb' }));

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, db_mode: DB_MODE, time: new Date().toISOString() });
});

// API Routes
app.use('/api', electionRoutes);
app.use('/api/admin', adminRoutes);

// Serve built React app in production (or when client/dist exists)
const distDir = path.resolve(process.cwd(), 'client', 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('/{*splat}', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

async function start() {
  await initDatabase();
  app.listen(PORT, () => {
    console.log(`[MVUAC Election Server] Running on http://localhost:${PORT} (DB: ${DB_MODE})`);
  });
}

start().catch((err) => {
  console.error('[MVUAC Election Server] Fatal startup error:', err);
  process.exit(1);
});
