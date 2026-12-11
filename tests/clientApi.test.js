import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';

describe('client adminRequest header merging', () => {
  const origFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = origFetch;
  });

  it('preserves Content-Type: application/json alongside x-admin-passcode on PATCH/POST', async () => {
    let captured;
    globalThis.fetch = async (url, init) => {
      captured = { url, init };
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    // Import client helper directly (only uses fetch for adminRequest)
    const mod = await import('../client/src/api/client.js');
    await mod.adminRequest('/settings', 'secret-123', {
      method: 'PATCH',
      body: JSON.stringify({ active_round: 1, status: 'closed' }),
    });

    assert.equal(captured.url, '/api/admin/settings');
    assert.equal(captured.init.method, 'PATCH');
    assert.equal(captured.init.headers['Content-Type'], 'application/json');
    assert.equal(captured.init.headers['x-admin-passcode'], 'secret-123');
  });
});
