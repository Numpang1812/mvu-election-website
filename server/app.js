import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { DB_MODE } from './db.js';
import { isLocalhostRequest } from './envMode.js';
import electionRoutes from './routes/election.js';
import adminRoutes from './routes/admin.js';

export function createApp({ serveStatic = true } = {}) {
  const app = express();

  app.use(
    helmet({
      contentSecurityPolicy: false, // Allows Google Fonts & data-URI candidate photos cleanly
      crossOriginEmbedderPolicy: false,
    })
  );
  app.use(cors());
  app.use(express.json({ limit: '4mb' }));

  // Health check
  app.get('/api/health', (req, res) => {
    const useTestCodes = isLocalhostRequest(req);
    res.json({
      ok: true,
      db_mode: DB_MODE,
      code_mode: useTestCodes ? 'test' : 'official',
      serverless: Boolean(process.env.VERCEL),
      time: new Date().toISOString(),
    });
  });

  // API Routes
  app.use('/api', electionRoutes);
  app.use('/api/admin', adminRoutes);

  // Serve built React app in persistent Node mode (Vercel serves dist/ via CDN)
  if (serveStatic) {
    const rootDist = path.resolve(process.cwd(), 'dist');
    const clientDist = path.resolve(process.cwd(), 'client', 'dist');
    const distDir = fs.existsSync(rootDist) ? rootDist : clientDist;
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('/{*splat}', (req, res, next) => {
        if (req.path.startsWith('/api')) return next();
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  return app;
}
