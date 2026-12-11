import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CODE_CSV_HEADERS,
  buildCodesCsvRows,
  getCodeDisplayName,
  serializeCsv,
} from '../client/src/utils/codeExport.js';

describe('code CSV export and slip name helpers', () => {
  it('includes participant number, name, alias, and organization in CSV rows', () => {
    const rows = buildCodesCsvRows(
      [
        {
          id: 1,
          code: 'CAL6NXVWQ',
          round: 1,
          is_used: false,
          label: '',
          attendee_number: 121,
          attendee_name: 'ខ្ចៅ វិសាល P1',
          attendee_search_alias: 'Kjav Visal',
          organization: 'Unlisted',
          used_at: null,
        },
        {
          id: 2,
          code: 'MVU2-AB12',
          round: 2,
          is_used: true,
          label: 'EC Member #1',
          used_at: '2026-12-12 19:00:00',
        },
      ],
      'https://mvu-election.example'
    );

    assert.deepEqual(rows[0], CODE_CSV_HEADERS);
    assert.ok(!CODE_CSV_HEADERS.includes('Status'));
    assert.deepEqual(rows[1], [
      121,
      'ខ្ចៅ វិសាល P1',
      'Kjav Visal',
      'Unlisted',
      'CAL6NXVWQ',
      'Round 1',
      '',
      'https://mvu-election.example/?code=CAL6NXVWQ',
      '',
    ]);
    assert.deepEqual(rows[2], [
      '',
      'EC Member #1',
      '',
      '',
      'MVU2-AB12',
      'Round 2',
      'EC Member #1',
      'https://mvu-election.example/?code=MVU2-AB12',
      '2026-12-12 19:00:00',
    ]);
  });

  it('resolves display name from attendee_name first, falling back to label', () => {
    assert.equal(
      getCodeDisplayName({ attendee_name: 'ឡេង គឹមស្រុង MVU-P5', label: 'Batch 1' }),
      'ឡេង គឹមស្រុង MVU-P5'
    );
    assert.equal(getCodeDisplayName({ attendee_name: null, label: 'Walk-in' }), 'Walk-in');
    assert.equal(getCodeDisplayName({ attendee_name: null, label: '' }), '');
  });

  it('serializes CSV with UTF-8 BOM and proper RFC-4180 quoting', () => {
    const csv = serializeCsv([
      ['Name', 'Code'],
      ['លោក ងួន, "សំណាង"', 'ABC123'],
    ]);

    assert.ok(csv.startsWith('\uFEFF'));
    assert.equal(csv, '\uFEFFName,Code\n"លោក ងួន, ""សំណាង""",ABC123');
  });
});
