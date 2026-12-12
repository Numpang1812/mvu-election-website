import crypto from 'node:crypto';
import { Router } from 'express';
import { db, DB_MODE, getSettings, getResultsData, computeCodeTag } from '../db.js';
import { isLocalhostRequest } from '../envMode.js';
import { broadcastUpdate } from '../sse.js';

const router = Router();
const SAFE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const OFFICIAL_CODE_LENGTH = 9;
const ATTENDEE_ORGANIZATIONS = ['Unlisted', 'MVU'];

function verifyPasscode(provided) {
  const expected = process.env.ADMIN_PASSCODE || 'mvu2026';
  const a = Buffer.from(String(provided || ''), 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function requireAdmin(req, res, next) {
  const passcode = req.headers['x-admin-passcode'];
  if (!verifyPasscode(passcode)) {
    return res.status(401).json({ error: 'UNAUTHORIZED' });
  }
  next();
}

function generateRandomToken(length = 5) {
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += SAFE_CHARS[bytes[i] % SAFE_CHARS.length];
  }
  return out;
}

// Build INSERT statements for missing ROUND2-XXXXX codes tied to each candidate
async function prepareRound2CandidateCodeInserts(candidates, { isTest = false } = {}) {
  const testFlag = isTest ? 1 : 0;
  const [existingCodesRes, existingOfficialRes] = await Promise.all([
    db.execute('SELECT code, candidate_id, round, is_test FROM voting_codes'),
    db.execute('SELECT code FROM official_codes'),
  ]);

  const usedCodeStrings = new Set([
    ...existingCodesRes.rows.map((r) => String(r.code)),
    ...existingOfficialRes.rows.map((r) => String(r.code)),
  ]);
  const existingCandidateIds = new Set(
    existingCodesRes.rows
      .filter(
        (r) =>
          Number(r.round) === 2 &&
          Number(r.is_test ?? 0) === testFlag &&
          r.candidate_id != null
      )
      .map((r) => Number(r.candidate_id))
  );

  const stmts = [];
  const generatedCodes = [];

  for (const cand of candidates) {
    const cid = Number(cand.id);
    if (existingCandidateIds.has(cid)) continue;

    let code;
    if (isTest) {
      const preferred = `ROUND2-TEST${Number(cand.ballot_number)}`;
      code = usedCodeStrings.has(preferred) ? `ROUND2-T${generateRandomToken(4)}` : preferred;
    } else {
      do {
        code = `ROUND2-${generateRandomToken(5)}`;
      } while (usedCodeStrings.has(code));
    }
    usedCodeStrings.add(code);
    existingCandidateIds.add(cid);

    const label = String(cand.name_km || cand.name_en || `Candidate #${cand.ballot_number}`);
    generatedCodes.push({
      code,
      label,
      candidate_id: cid,
      ballot_number: Number(cand.ballot_number),
      name_km: String(cand.name_km || ''),
      name_en: String(cand.name_en || ''),
    });
    stmts.push({
      sql: `INSERT INTO voting_codes (code, round, label, candidate_id, is_test) VALUES (?, 2, ?, ?, ?)`,
      args: [code, label, cid, testFlag],
    });
  }

  return { stmts, generatedCodes };
}

router.post('/verify', (req, res) => {
  const passcode = req.body?.passcode ?? req.headers['x-admin-passcode'];
  if (!verifyPasscode(passcode)) {
    return res.status(401).json({ ok: false, error: 'INVALID_PASSCODE' });
  }
  return res.json({ ok: true, db_mode: DB_MODE });
});

router.use(requireAdmin);

// Full admin overview
router.get('/overview', async (req, res) => {
  try {
    const useTestCodes = isLocalhostRequest(req);
    const votesTable = useTestCodes ? 'test_votes' : 'votes';
    const [settings, r1Results, r2Results, allCandRes, r1CodeStatsRes, r2CodeStatsRes] =
      await Promise.all([
        getSettings(),
        getResultsData(1, { useTestCodes }),
        getResultsData(2, { useTestCodes }),
        db.execute(`
          SELECT c.*,
            (SELECT COUNT(*) FROM ${votesTable} v1 WHERE v1.candidate_id = c.id AND v1.round = 1) AS r1_votes,
            (SELECT COUNT(*) FROM ${votesTable} v2 WHERE v2.candidate_id = c.id AND v2.round = 2) AS r2_votes
          FROM candidates c
          ORDER BY c.ballot_number ASC
        `),
        useTestCodes
          ? db.execute(`
              SELECT
                COUNT(*) AS total,
                SUM(CASE WHEN is_used = 1 THEN 1 ELSE 0 END) AS used
              FROM voting_codes
              WHERE round = 1
            `)
          : db.execute(`
              SELECT
                COUNT(*) AS total,
                SUM(CASE WHEN is_used = 1 THEN 1 ELSE 0 END) AS used
              FROM official_codes
            `),
        db.execute({
          sql: `
            SELECT
              COUNT(*) AS total,
              SUM(CASE WHEN is_used = 1 THEN 1 ELSE 0 END) AS used
            FROM voting_codes
            WHERE round = 2 AND is_test = ?
          `,
          args: [useTestCodes ? 1 : 0],
        }),
      ]);

    const codeStats = {
      1: {
        total: Number(r1CodeStatsRes.rows[0]?.total ?? 0),
        used: Number(r1CodeStatsRes.rows[0]?.used ?? 0),
      },
      2: {
        total: Number(r2CodeStatsRes.rows[0]?.total ?? 0),
        used: Number(r2CodeStatsRes.rows[0]?.used ?? 0),
      },
    };

    res.json({
      db_mode: DB_MODE,
      code_mode: useTestCodes ? 'test' : 'official',
      settings,
      code_stats: codeStats,
      round1: r1Results,
      round2: r2Results,
      candidates: allCandRes.rows.map((r) => ({
        id: Number(r.id),
        ballot_number: Number(r.ballot_number),
        name_km: String(r.name_km),
        name_en: String(r.name_en),
        generation_km: String(r.generation_km),
        generation_en: String(r.generation_en),
        role_km: String(r.role_km),
        role_en: String(r.role_en),
        bio_km: String(r.bio_km),
        bio_en: String(r.bio_en),
        photo_url: String(r.photo_url || ''),
        in_round_1: Number(r.in_round_1) === 1,
        in_round_2: Number(r.in_round_2) === 1,
        r1_votes: Number(r.r1_votes),
        r2_votes: Number(r.r2_votes),
      })),
    });
  } catch (err) {
    console.error('[ADMIN] overview error:', err);
    res.status(500).json({ error: 'SERVER_ERROR' });
  }
});

// Update election settings (round, status, seats, event metadata)
router.patch('/settings', async (req, res) => {
  try {
    const body = req.body || {};
    const current = await getSettings();
    const activeRound = body.active_round !== undefined ? Number(body.active_round) : current.active_round;
    const status = body.status !== undefined ? String(body.status) : current.status;
    const seatsCount = body.seats_count !== undefined ? Number(body.seats_count) : current.seats_count;

    if (![1, 2].includes(activeRound)) {
      return res.status(400).json({ error: 'INVALID_ROUND' });
    }
    if (!['not_started', 'waiting', 'open', 'closed'].includes(status)) {
      return res.status(400).json({ error: 'INVALID_STATUS' });
    }
    if (!Number.isInteger(seatsCount) || seatsCount < 1 || seatsCount > 50) {
      return res.status(400).json({ error: 'INVALID_SEATS' });
    }

    await db.execute({
      sql: `UPDATE election_settings
            SET active_round = ?,
                status = ?,
                seats_count = ?,
                title_km = ?,
                title_en = ?,
                event_date_km = ?,
                event_date_en = ?,
                venue_km = ?,
                venue_en = ?,
                updated_at = datetime('now')
            WHERE id = 1`,
      args: [
        activeRound,
        status,
        seatsCount,
        req.body.title_km !== undefined ? String(req.body.title_km) : current.title_km,
        req.body.title_en !== undefined ? String(req.body.title_en) : current.title_en,
        req.body.event_date_km !== undefined ? String(req.body.event_date_km) : current.event_date_km,
        req.body.event_date_en !== undefined ? String(req.body.event_date_en) : current.event_date_en,
        req.body.venue_km !== undefined ? String(req.body.venue_km) : current.venue_km,
        req.body.venue_en !== undefined ? String(req.body.venue_en) : current.venue_en,
      ],
    });

    const updated = await getSettings();
    broadcastUpdate('results');
    res.json({ settings: updated });
  } catch (err) {
    console.error('[ADMIN] PATCH /settings error:', err);
    res.status(500).json({ error: 'SERVER_ERROR' });
  }
});

// Promote selected candidates (or default Top N Round 1 winners with >0 votes) into Round 2
router.post('/advance-round-2', async (req, res) => {
  try {
    const useTestCodes = isLocalhostRequest(req);
    const r1 = await getResultsData(1, { useTestCodes });

    const requestedIds = Array.isArray(req.body?.candidate_ids)
      ? [...new Set(req.body.candidate_ids.map(Number).filter((n) => Number.isInteger(n) && n > 0))]
      : null;

    let winners;
    if (requestedIds !== null) {
      if (requestedIds.length === 0) {
        return res.status(400).json({ error: 'NO_CANDIDATES_SELECTED' });
      }
      const idSet = new Set(requestedIds);
      winners = r1.candidates.filter((c) => idSet.has(c.id));
      if (winners.length === 0) {
        return res.status(400).json({ error: 'NO_CANDIDATES_SELECTED' });
      }
    } else {
      winners = r1.candidates.filter((c) => c.qualified);
      if (winners.length === 0) {
        return res.status(400).json({ error: 'NO_ROUND1_WINNERS' });
      }
    }

    const winnerIds = winners.map((w) => w.id);
    const generateCodes = req.body?.generate_codes !== false;
    const openImmediately = req.body?.open_immediately === true;

    const stmts = [{ sql: 'UPDATE candidates SET in_round_2 = 0', args: [] }];
    for (const id of winnerIds) {
      stmts.push({ sql: 'UPDATE candidates SET in_round_2 = 1 WHERE id = ?', args: [id] });
    }
    stmts.push({
      sql: `UPDATE election_settings
            SET active_round = 2, status = ?, updated_at = datetime('now')
            WHERE id = 1`,
      args: [openImmediately ? 'open' : 'waiting'],
    });

    let generatedCodes = [];
    if (generateCodes) {
      const prepared = await prepareRound2CandidateCodeInserts(winners, { isTest: useTestCodes });
      generatedCodes = prepared.generatedCodes;
      stmts.push(...prepared.stmts);
    }

    await db.batch(stmts, 'write');
    broadcastUpdate('results');

    res.json({
      promoted_count: winners.length,
      status: openImmediately ? 'open' : 'waiting',
      winners: winners.map((w) => ({
        id: w.id,
        ballot_number: w.ballot_number,
        name_km: w.name_km,
        name_en: w.name_en,
        votes: w.votes,
      })),
      generated_codes: generatedCodes,
      tie_warning: r1.ties.round1_cutoff,
    });
  } catch (err) {
    console.error('[ADMIN] advance-round-2 error:', err);
    res.status(500).json({ error: 'SERVER_ERROR' });
  }
});

// Candidate CRUD
router.post('/candidates', async (req, res) => {
  try {
    const {
      ballot_number,
      name_km,
      name_en,
      generation_km = '',
      generation_en = '',
      role_km = '',
      role_en = '',
      bio_km = '',
      bio_en = '',
      photo_url = '',
      in_round_1 = true,
      in_round_2 = true,
    } = req.body || {};

    if (!name_km || !Number.isInteger(Number(ballot_number))) {
      return res.status(400).json({ error: 'INVALID_CANDIDATE_FIELDS' });
    }

    const result = await db.execute({
      sql: `INSERT INTO candidates (
              ballot_number, name_km, name_en, generation_km, generation_en,
              role_km, role_en, bio_km, bio_en, photo_url, in_round_1, in_round_2
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        Number(ballot_number),
        String(name_km).trim(),
        String(name_en || name_km).trim(),
        String(generation_km).trim(),
        String(generation_en).trim(),
        String(role_km).trim(),
        String(role_en).trim(),
        String(bio_km).trim(),
        String(bio_en).trim(),
        String(photo_url).trim(),
        in_round_1 ? 1 : 0,
        in_round_2 ? 1 : 0,
      ],
    });

    broadcastUpdate('results');
    res.status(201).json({ id: Number(result.lastInsertRowid) });
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'BALLOT_NUMBER_EXISTS' });
    }
    console.error('[ADMIN] POST /candidates error:', err);
    res.status(500).json({ error: 'SERVER_ERROR' });
  }
});

router.put('/candidates/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const existingRes = await db.execute({ sql: 'SELECT * FROM candidates WHERE id = ?', args: [id] });
    const curr = existingRes.rows[0];
    if (!curr) return res.status(404).json({ error: 'NOT_FOUND' });

    const b = req.body || {};
    await db.execute({
      sql: `UPDATE candidates
            SET ballot_number = ?, name_km = ?, name_en = ?,
                generation_km = ?, generation_en = ?,
                role_km = ?, role_en = ?,
                bio_km = ?, bio_en = ?,
                photo_url = ?, in_round_1 = ?, in_round_2 = ?
            WHERE id = ?`,
      args: [
        b.ballot_number !== undefined ? Number(b.ballot_number) : Number(curr.ballot_number),
        b.name_km !== undefined ? String(b.name_km).trim() : String(curr.name_km),
        b.name_en !== undefined ? String(b.name_en).trim() : String(curr.name_en),
        b.generation_km !== undefined ? String(b.generation_km).trim() : String(curr.generation_km),
        b.generation_en !== undefined ? String(b.generation_en).trim() : String(curr.generation_en),
        b.role_km !== undefined ? String(b.role_km).trim() : String(curr.role_km),
        b.role_en !== undefined ? String(b.role_en).trim() : String(curr.role_en),
        b.bio_km !== undefined ? String(b.bio_km).trim() : String(curr.bio_km),
        b.bio_en !== undefined ? String(b.bio_en).trim() : String(curr.bio_en),
        b.photo_url !== undefined ? String(b.photo_url).trim() : String(curr.photo_url),
        b.in_round_1 !== undefined ? (b.in_round_1 ? 1 : 0) : Number(curr.in_round_1),
        b.in_round_2 !== undefined ? (b.in_round_2 ? 1 : 0) : Number(curr.in_round_2),
        id,
      ],
    });

    broadcastUpdate('results');
    res.json({ ok: true });
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'BALLOT_NUMBER_EXISTS' });
    }
    console.error('[ADMIN] PUT /candidates error:', err);
    res.status(500).json({ error: 'SERVER_ERROR' });
  }
});

router.delete('/candidates/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    await db.batch(
      [
        { sql: 'DELETE FROM votes WHERE candidate_id = ?', args: [id] },
        { sql: 'DELETE FROM test_votes WHERE candidate_id = ?', args: [id] },
        { sql: 'DELETE FROM candidates WHERE id = ?', args: [id] },
      ],
      'write'
    );
    broadcastUpdate('results');
    res.json({ ok: true });
  } catch (err) {
    console.error('[ADMIN] DELETE /candidates error:', err);
    res.status(500).json({ error: 'SERVER_ERROR' });
  }
});

// Voting Codes management
// Localhost (useTestCodes): Round 1 uses `voting_codes WHERE round = 1` (never touches `official_codes`)
// Production (!useTestCodes): Round 1 uses `official_codes`
router.get('/codes', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const useTestCodes = isLocalhostRequest(req);
    const round = req.query.round ? Number(req.query.round) : null;
    const codes = [];

    if (round === null || round === 1) {
      if (useTestCodes) {
        const r1Res = await db.execute(
          'SELECT id, code, round, label, is_used, used_at, created_at FROM voting_codes WHERE round = 1 ORDER BY is_used ASC, id DESC'
        );
        for (const r of r1Res.rows) {
          codes.push({
            id: Number(r.id),
            code: String(r.code),
            round: 1,
            label: String(r.label || ''),
            is_used: Number(r.is_used) === 1,
            used_at: r.used_at ? String(r.used_at) : null,
            created_at: String(r.created_at),
          });
        }
      } else {
        const r1Res = await db.execute(
          `SELECT c.id, c.code, c.label, c.is_used, a.attendee_number, a.attendee_name, a.search_alias, a.organization
           FROM official_codes c
           LEFT JOIN official_code_attendees a ON a.code_id = c.id
           ORDER BY c.is_used ASC, c.id ASC`
        );
        for (const r of r1Res.rows) {
          codes.push({
            id: Number(r.id),
            code: String(r.code),
            round: 1,
            label: String(r.label || ''),
            attendee_number: r.attendee_number === null ? null : Number(r.attendee_number),
            attendee_name: r.attendee_name ?? null,
            attendee_search_alias: r.search_alias ?? null,
            organization: r.organization ?? null,
            is_used: Number(r.is_used) === 1,
            used_at: null,
            created_at: null,
          });
        }
      }
    }

    if (round === null || round === 2) {
      const r2Res = await db.execute({
        sql: `SELECT vc.id, vc.code, vc.round, vc.label, vc.is_used, vc.used_at, vc.created_at, vc.candidate_id,
                     c.ballot_number, c.name_km, c.name_en, c.generation_km, c.generation_en
              FROM voting_codes vc
              LEFT JOIN candidates c ON c.id = vc.candidate_id
              WHERE vc.round = 2 AND vc.is_test = ?
              ORDER BY vc.is_used ASC, COALESCE(c.ballot_number, 999999) ASC, vc.id ASC`,
        args: [useTestCodes ? 1 : 0],
      });
      for (const r of r2Res.rows) {
        codes.push({
          id: Number(r.id),
          code: String(r.code),
          round: 2,
          label: String(r.label || ''),
          candidate_id: r.candidate_id == null ? null : Number(r.candidate_id),
          attendee_number: r.ballot_number == null ? null : Number(r.ballot_number),
          attendee_name: r.name_km ? String(r.name_km) : null,
          attendee_search_alias: r.name_en ? String(r.name_en) : null,
          organization: r.generation_en || r.generation_km ? String(r.generation_en || r.generation_km) : null,
          is_used: Number(r.is_used) === 1,
          used_at: r.used_at ? String(r.used_at) : null,
          created_at: String(r.created_at),
        });
      }
    }

    res.json({ code_mode: useTestCodes ? 'test' : 'official', codes });
  } catch (err) {
    console.error('[ADMIN] GET /codes error:', err);
    res.status(500).json({ error: 'SERVER_ERROR' });
  }
});

router.post('/participants', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (isLocalhostRequest(req)) {
    return res.status(400).json({ error: 'OFFICIAL_CODES_REQUIRED' });
  }

  const { name, search_alias: alias = '', organization } = req.body ?? {};
  if (typeof name !== 'string' || !name.trim() || name.length > 160 ||
      typeof alias !== 'string' || alias.length > 160 || !ATTENDEE_ORGANIZATIONS.includes(organization)) {
    return res.status(400).json({ error: 'INVALID_PARTICIPANT_FIELDS' });
  }

  let tx;
  try {
    tx = await db.transaction('write');
    let code;
    let codeId;
    for (let attempt = 0; attempt < 10 && codeId === undefined; attempt++) {
      code = generateRandomToken(OFFICIAL_CODE_LENGTH);
      const { rows } = await tx.execute({
        sql: `INSERT INTO official_codes (code, is_used)
              SELECT ?, 0 WHERE NOT EXISTS (SELECT 1 FROM voting_codes WHERE round = 2 AND code = ?)
              ON CONFLICT(code) DO NOTHING RETURNING id`,
        args: [code, code],
      });
      codeId = rows[0]?.id;
    }
    if (codeId === undefined) throw new Error('Unable to generate a unique official code');

    const { rows: [participant] } = await tx.execute({
      sql: `INSERT INTO official_code_attendees (code_id, attendee_number, attendee_name, search_alias, organization)
            VALUES (?, (SELECT COALESCE(MAX(attendee_number), 0) + 1 FROM official_code_attendees), ?, ?, ?)
            RETURNING attendee_number`,
      args: [codeId, name.trim(), alias.trim(), organization],
    });
    await tx.commit();
    broadcastUpdate('results');
    res.status(201).json({ code, attendee_number: Number(participant.attendee_number) });
  } catch (err) {
    if (tx && !tx.closed) await tx.rollback();
    console.error('[ADMIN] POST /participants error:', err);
    res.status(500).json({ error: 'SERVER_ERROR' });
  }
});

// Ensure every standing candidate (or promoted Round 2 candidates) has a ROUND2- code tied to them
router.post('/codes/sync-round-2', async (req, res) => {
  try {
    const useTestCodes = isLocalhostRequest(req);
    const promotedRes = await db.execute(
      'SELECT id, ballot_number, name_km, name_en FROM candidates WHERE in_round_2 = 1 ORDER BY ballot_number ASC'
    );
    const targetRows =
      promotedRes.rows.length > 0
        ? promotedRes.rows
        : (
            await db.execute(
              'SELECT id, ballot_number, name_km, name_en FROM candidates ORDER BY ballot_number ASC'
            )
          ).rows;

    const { stmts, generatedCodes } = await prepareRound2CandidateCodeInserts(targetRows, {
      isTest: useTestCodes,
    });
    if (stmts.length > 0) {
      await db.batch(stmts, 'write');
      broadcastUpdate('results');
    }

    res.status(201).json({ count: generatedCodes.length, codes: generatedCodes });
  } catch (err) {
    console.error('[ADMIN] POST /codes/sync-round-2 error:', err);
    res.status(500).json({ error: 'SERVER_ERROR' });
  }
});

router.post('/codes/generate', async (req, res) => {
  try {
    const useTestCodes = isLocalhostRequest(req);
    const round = Number(req.body?.round ?? 1);
    const count = Math.min(Math.max(Number(req.body?.count ?? 10), 1), 500);
    const defaultPrefix = round === 2 ? 'ROUND2' : useTestCodes ? 'TEST' : '';
    const prefix = String(req.body?.prefix ?? defaultPrefix)
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 8);
    const label = typeof req.body?.label === 'string' ? req.body.label.trim() : '';

    if (![1, 2].includes(round)) {
      return res.status(400).json({ error: 'INVALID_ROUND' });
    }
    if (!label || label.length > 60) {
      return res.status(400).json({ error: 'INVALID_BATCH_NAME' });
    }

    const existingQueries = useTestCodes
      ? [db.execute('SELECT code FROM voting_codes')]
      : [
          db.execute('SELECT code FROM official_codes'),
          db.execute('SELECT code FROM voting_codes WHERE round = 2'),
        ];
    const existingResults = await Promise.all(existingQueries);
    const existing = new Set(
      existingResults.flatMap((resSet) => resSet.rows.map((r) => String(r.code)))
    );

    const newCodes = [];
    const stmts = [];
    let attempts = 0;

    while (newCodes.length < count && attempts < count * 10) {
      attempts++;
      const candidateCode = prefix
        ? `${prefix}-${generateRandomToken(5)}`
        : generateRandomToken(OFFICIAL_CODE_LENGTH);
      if (existing.has(candidateCode)) continue;
      existing.add(candidateCode);
      newCodes.push(candidateCode);
      if (round === 1 && !useTestCodes) {
        stmts.push({
          sql: 'INSERT INTO official_codes (code, label, is_used) VALUES (?, ?, 0)',
          args: [candidateCode, label],
        });
      } else {
        stmts.push({
          sql: 'INSERT INTO voting_codes (code, round, label, is_test) VALUES (?, ?, ?, ?)',
          args: [candidateCode, round, label, useTestCodes ? 1 : 0],
        });
      }
    }

    await db.batch(stmts, 'write');
    broadcastUpdate('results');
    res.status(201).json({ count: newCodes.length, codes: newCodes });
  } catch (err) {
    console.error('[ADMIN] POST /codes/generate error:', err);
    res.status(500).json({ error: 'SERVER_ERROR' });
  }
});

router.post('/codes/delete-batch', async (req, res) => {
  const { round, ids } = req.body ?? {};
  if (![1, 2].includes(round) || !Array.isArray(ids) || !ids.length ||
      ids.some((id) => !Number.isSafeInteger(id) || id <= 0) || new Set(ids).size !== ids.length) {
    return res.status(400).json({ error: 'INVALID_BATCH_SELECTION' });
  }

  const useTestCodes = isLocalhostRequest(req);
  const official = round === 1 && !useTestCodes;
  const selectedIds = JSON.stringify(ids);
  let tx;
  try {
    tx = await db.transaction('write');
    const deleted = await tx.execute({
      sql: official
        ? `DELETE FROM official_codes WHERE id IN (SELECT value FROM json_each(?)) AND is_used = 0`
        : round === 2
        ? `DELETE FROM voting_codes WHERE id IN (SELECT value FROM json_each(?)) AND is_used = 0 AND round = 2 AND is_test = ?`
        : `DELETE FROM voting_codes WHERE id IN (SELECT value FROM json_each(?)) AND is_used = 0 AND round = 1`,
      args: official ? [selectedIds] : round === 2 ? [selectedIds, useTestCodes ? 1 : 0] : [selectedIds],
    });
    if (deleted.rowsAffected !== ids.length) {
      await tx.rollback();
      return res.status(409).json({ error: 'CANNOT_DELETE_USED_OR_MISSING' });
    }
    if (official) {
      await tx.execute({
        sql: 'DELETE FROM official_code_attendees WHERE code_id IN (SELECT value FROM json_each(?))',
        args: [selectedIds],
      });
    }
    await tx.commit();
    broadcastUpdate('results');
    res.json({ count: deleted.rowsAffected });
  } catch (err) {
    if (tx && !tx.closed) await tx.rollback();
    console.error('[ADMIN] POST /codes/delete-batch error:', err);
    res.status(500).json({ error: 'SERVER_ERROR' });
  }
});

// Revoke an unused code (is_used = true) or make a used/revoked code available again (is_used = false)
// When making a code available again, atomically voids any vote recorded with its salted HMAC code_tag.
router.patch('/codes/:id', async (req, res) => {
  let tx;
  try {
    const useTestCodes = isLocalhostRequest(req);
    const id = Number(req.params.id);
    const round = Number(req.body?.round ?? req.query.round ?? 1);
    const isUsed = Boolean(req.body?.is_used);

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'INVALID_ID' });
    }
    if (![1, 2].includes(round)) {
      return res.status(400).json({ error: 'INVALID_ROUND' });
    }

    const usedVal = isUsed ? 1 : 0;
    const usedAt = isUsed ? new Date().toISOString() : null;
    const isOfficialR1 = round === 1 && !useTestCodes;
    const votesTable = useTestCodes ? 'test_votes' : 'votes';

    tx = await db.transaction('write');
    const lookupRes = isOfficialR1
      ? await tx.execute({
          sql: 'SELECT code FROM official_codes WHERE id = ?',
          args: [id],
        })
      : round === 2
      ? await tx.execute({
          sql: 'SELECT code FROM voting_codes WHERE id = ? AND round = 2 AND is_test = ?',
          args: [id, useTestCodes ? 1 : 0],
        })
      : await tx.execute({
          sql: 'SELECT code FROM voting_codes WHERE id = ? AND round = 1',
          args: [id],
        });

    const codeRow = lookupRes.rows[0];
    if (!codeRow) {
      await tx.rollback();
      return res.status(404).json({ error: 'CODE_NOT_FOUND' });
    }

    if (isOfficialR1) {
      await tx.execute({
        sql: 'UPDATE official_codes SET is_used = ? WHERE id = ?',
        args: [usedVal, id],
      });
    } else if (round === 2) {
      await tx.execute({
        sql: 'UPDATE voting_codes SET is_used = ?, used_at = ? WHERE id = ? AND round = 2 AND is_test = ?',
        args: [usedVal, usedAt, id, useTestCodes ? 1 : 0],
      });
    } else {
      await tx.execute({
        sql: 'UPDATE voting_codes SET is_used = ?, used_at = ? WHERE id = ? AND round = 1',
        args: [usedVal, usedAt, id],
      });
    }

    let voidedVotes = 0;
    if (!isUsed) {
      const codeTag = computeCodeTag(String(codeRow.code), round);
      const delRes = await tx.execute({
        sql: `DELETE FROM ${votesTable} WHERE round = ? AND code_tag = ?`,
        args: [round, codeTag],
      });
      voidedVotes = Number(delRes.rowsAffected ?? 0);
    }

    await tx.commit();
    broadcastUpdate('results');
    res.json({ ok: true, id, round, is_used: isUsed, voided_votes: voidedVotes });
  } catch (err) {
    if (tx && !tx.closed) await tx.rollback();
    console.error('[ADMIN] PATCH /codes/:id error:', err);
    res.status(500).json({ error: 'SERVER_ERROR' });
  }
});

router.delete('/codes/:id', async (req, res) => {
  try {
    const useTestCodes = isLocalhostRequest(req);
    const id = Number(req.params.id);
    const round = Number(req.query.round || 1);
    const result =
      round === 1 && !useTestCodes
        ? await db.execute({
            sql: 'DELETE FROM official_codes WHERE id = ? AND is_used = 0',
            args: [id],
          })
        : round === 2
        ? await db.execute({
            sql: 'DELETE FROM voting_codes WHERE id = ? AND round = 2 AND is_test = ? AND is_used = 0',
            args: [id, useTestCodes ? 1 : 0],
          })
        : await db.execute({
            sql: 'DELETE FROM voting_codes WHERE id = ? AND round = 1 AND is_used = 0',
            args: [id],
          });
    if (result.rowsAffected === 0) {
      return res.status(400).json({ error: 'CANNOT_DELETE_USED_OR_MISSING' });
    }
    broadcastUpdate('results');
    res.json({ ok: true });
  } catch (err) {
    console.error('[ADMIN] DELETE /codes error:', err);
    res.status(500).json({ error: 'SERVER_ERROR' });
  }
});

// Reset votes & mark codes unused for a specific round (for rehearsal cleanup)
// On localhost, NEVER resets production `votes` or `official_codes`!
router.post('/reset-round', async (req, res) => {
  try {
    const useTestCodes = isLocalhostRequest(req);
    const round = Number(req.body?.round);
    if (![1, 2].includes(round)) {
      return res.status(400).json({ error: 'INVALID_ROUND' });
    }
    if (req.body?.confirm !== 'RESET') {
      return res.status(400).json({ error: 'CONFIRMATION_REQUIRED' });
    }

    const stmts = useTestCodes
      ? [
          { sql: 'DELETE FROM test_votes WHERE round = ?', args: [round] },
          round === 2
            ? {
                sql: 'UPDATE voting_codes SET is_used = 0, used_at = NULL WHERE round = 2 AND is_test = 1',
                args: [],
              }
            : {
                sql: 'UPDATE voting_codes SET is_used = 0, used_at = NULL WHERE round = 1',
                args: [],
              },
        ]
      : round === 1
      ? [
          { sql: 'DELETE FROM votes WHERE round = 1', args: [] },
          { sql: 'UPDATE official_codes SET is_used = 0', args: [] },
        ]
      : [
          { sql: 'DELETE FROM votes WHERE round = 2', args: [] },
          {
            sql: 'UPDATE voting_codes SET is_used = 0, used_at = NULL WHERE round = 2 AND is_test = 0',
            args: [],
          },
        ];
    await db.batch(stmts, 'write');
    broadcastUpdate('results');
    res.json({ ok: true, round, code_mode: useTestCodes ? 'test' : 'official' });
  } catch (err) {
    console.error('[ADMIN] reset-round error:', err);
    res.status(500).json({ error: 'SERVER_ERROR' });
  }
});

export default router;
