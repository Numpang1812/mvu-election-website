import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { isLocalhostRequest } from '../server/envMode.js';

describe('isLocalhostRequest', () => {
  const originalOverride = process.env.USE_TEST_CODES;

  afterEach(() => {
    if (originalOverride === undefined) {
      delete process.env.USE_TEST_CODES;
    } else {
      process.env.USE_TEST_CODES = originalOverride;
    }
  });

  it('returns true for localhost variants', () => {
    delete process.env.USE_TEST_CODES;
    for (const host of [
      'localhost',
      'localhost:3001',
      'LOCALHOST:5173',
      '127.0.0.1',
      '127.0.0.1:3001',
      '[::1]:3001',
      'dev.localhost:3001',
    ]) {
      assert.equal(isLocalhostRequest({ headers: { host } }), true, `expected true for ${host}`);
    }
  });

  it('returns false for deployed domains, LAN IPs, and empty hosts', () => {
    delete process.env.USE_TEST_CODES;
    for (const host of [
      'vote.mvuac.org',
      'mvu-election-website.vercel.app',
      'mvu-election.onrender.com',
      '192.168.1.50:3001',
      'localhost.evil.com',
      '',
    ]) {
      assert.equal(isLocalhostRequest({ headers: { host } }), false, `expected false for ${host}`);
    }
  });

  it('prefers x-forwarded-host and reads first proxy entry', () => {
    delete process.env.USE_TEST_CODES;
    assert.equal(
      isLocalhostRequest({
        headers: {
          host: '127.0.0.1:3001',
          'x-forwarded-host': 'vote.mvuac.org, 127.0.0.1:3001',
        },
      }),
      false
    );
    assert.equal(
      isLocalhostRequest({
        headers: {
          host: 'example.com',
          'x-forwarded-host': 'localhost:5173',
        },
      }),
      true
    );
  });

  it('honors USE_TEST_CODES env override', () => {
    process.env.USE_TEST_CODES = 'true';
    assert.equal(isLocalhostRequest({ headers: { host: 'vote.mvuac.org' } }), true);

    process.env.USE_TEST_CODES = 'false';
    assert.equal(isLocalhostRequest({ headers: { host: 'localhost:3001' } }), false);
  });
});
