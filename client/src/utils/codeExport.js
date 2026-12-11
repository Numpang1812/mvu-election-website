export const CODE_CSV_HEADERS = [
  'No.',
  'Name',
  'Alias',
  'Organization',
  'Code',
  'Round',
  'Status',
  'Label',
  'Direct Voting Link',
  'Used At',
];

export function getCodeDisplayName(codeRow) {
  return codeRow?.attendee_name || codeRow?.label || '';
}

export function buildCodesCsvRows(codeRows, baseUrl = '') {
  return [
    CODE_CSV_HEADERS,
    ...codeRows.map((c) => [
      c.attendee_number ?? '',
      getCodeDisplayName(c),
      c.attendee_search_alias || '',
      c.organization || '',
      c.code,
      `Round ${c.round}`,
      c.is_used ? 'Used' : 'Unused',
      c.label || '',
      baseUrl ? `${baseUrl}/?code=${c.code}` : `/?code=${c.code}`,
      c.used_at || '',
    ]),
  ];
}

export function serializeCsv(rows) {
  const escaped = rows
    .map((r) =>
      r
        .map((cell) => {
          const s = String(cell ?? '');
          return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
        })
        .join(',')
    )
    .join('\n');
  return '\uFEFF' + escaped;
}
