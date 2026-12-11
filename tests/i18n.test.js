import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { translations, formatNumber } from '../client/src/i18n/translations.js';

describe('i18n translations and Khmer numeral formatting', () => {
  it('formats Arabic digits into Khmer numerals for km and preserves them for en', () => {
    assert.equal(formatNumber(2026, 'km'), '២០២៦');
    assert.equal(formatNumber('01', 'km'), '០១');
    assert.equal(formatNumber('12/300', 'km'), '១២/៣០០');
    assert.equal(formatNumber(2026, 'en'), '2026');
  });

  it('keeps complete top-level key parity between km and en', () => {
    const kmKeys = Object.keys(translations.km).sort();
    const enKeys = Object.keys(translations.en).sort();
    assert.deepEqual(kmKeys, enKeys);
  });

  it('keeps complete admin key parity between km and en with non-empty values', () => {
    const kmAdminKeys = Object.keys(translations.km.admin).sort();
    const enAdminKeys = Object.keys(translations.en.admin).sort();
    assert.deepEqual(kmAdminKeys, enAdminKeys);

    for (const key of kmAdminKeys) {
      assert.ok(
        String(translations.km.admin[key]).trim().length > 0,
        `km.admin.${key} should not be empty`
      );
      assert.ok(
        String(translations.en.admin[key]).trim().length > 0,
        `en.admin.${key} should not be empty`
      );
    }
  });
});
