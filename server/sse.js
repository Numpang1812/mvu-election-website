import { getResultsData } from './db.js';

const sseClients = new Set();

export function registerSseClient(res, requestedRound = null, useTestCodes = false) {
  const client = { res, requestedRound, useTestCodes };
  sseClients.add(client);

  res.on('close', () => {
    sseClients.delete(client);
  });

  return client;
}

export async function broadcastUpdate(eventType = 'update') {
  if (sseClients.size === 0) return;

  try {
    // Cache fetched round + mode payloads per broadcast cycle
    const cache = new Map();
    const getPayload = async (roundKey, useTestCodes) => {
      const cacheKey = `${roundKey}:${useTestCodes ? 'test' : 'prod'}`;
      if (!cache.has(cacheKey)) {
        cache.set(
          cacheKey,
          await getResultsData(roundKey === 'active' ? undefined : roundKey, { useTestCodes })
        );
      }
      return cache.get(cacheKey);
    };

    for (const client of sseClients) {
      const key = client.requestedRound ?? 'active';
      const data = await getPayload(key, client.useTestCodes);
      const msg = `event: ${eventType}\ndata: ${JSON.stringify(data)}\n\n`;
      client.res.write(msg);
    }
  } catch (err) {
    console.error('[SSE] Broadcast failed:', err.message);
  }
}

// Keep connections alive through proxies (unref so test processes exit cleanly)
const heartbeat = setInterval(() => {
  for (const client of sseClients) {
    try {
      client.res.write(': heartbeat\n\n');
    } catch {
      sseClients.delete(client);
    }
  }
}, 25000);
heartbeat.unref?.();
