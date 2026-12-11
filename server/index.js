import 'dotenv/config';
import { initDatabase, DB_MODE } from './db.js';
import { createApp } from './app.js';

const PORT = Number(process.env.PORT || 3001);
const app = createApp();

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
