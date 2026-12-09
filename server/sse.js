import { getResultsData } from './db.js';

const sseClients = new Set();

export function registerSseClient(res, requestedRound = null) {
  const client = { res, requestedRound };
  sseClients.add(client);

  res.on('close', () => {
    sseClients.delete(client);
  });

  return client;
}

export async function broadcastUpdate(eventType = 'update') {
  if (sseClients.size === 0) return;

  try {
    // Cache fetched round payloads per broadcast cycle
    const cache = new Map();
    const getPayload = async (roundKey) => {
      if (!cache.has(roundKey)) {
        cache.set(roundKey, await getResultsData(roundKey === 'active' ? undefined : roundKey));
      }
      return cache.get(roundKey);
    };

    for (const client of sseClients) {
      const key = client.requestedRound ?? 'active';
      const data = await getPayload(key);
      const msg = `event: ${eventType}\ndata: ${JSON.stringify(data)}\n\n`;
      client.res.write(msg);
    }
  } catch (err) {
    console.error('[SSE] Broadcast failed:', err.message);
  }
}

// Keep connections alive through proxies
setInterval(() => {
  for (const client of sseClients) {
    try {
      client.res.write(': heartbeat\n\n');
    } catch {
      sseClients.delete(client);
    }
  }
}, 25000);
