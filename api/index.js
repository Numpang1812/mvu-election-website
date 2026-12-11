import { initDatabase } from '../server/db.js';
import { createApp } from '../server/app.js';

const app = createApp({ serveStatic: false });
let initPromise = null;

export default async function handler(req, res) {
  if (!initPromise) {
    initPromise = initDatabase().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  await initPromise;
  return app(req, res);
}
