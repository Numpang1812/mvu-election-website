import crypto from 'node:crypto';
import { Router } from 'express';
import { db, DB_MODE, getSettings, getResultsData } from '../db.js';
import { broadcastUpdate } from '../sse.js';

const router = Router();
const SAFE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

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
    const [settings, r1Results, r2Results, allCandRes, codeStatsRes] = await Promise.all([
      getSettings(),
      getResultsData(1),
      getResultsData(2),
      db.execute(`
        SELECT c.*,
          (SELECT COUNT(*) FROM votes v1 WHERE v1.candidate_id = c.id AND v1.round = 1) AS r1_votes,
          (SELECT COUNT(*) FROM votes v2 WHERE v2.candidate_id = c.id AND v2.round = 2) AS r2_votes
        FROM candidates c
        ORDER BY c.ballot_number ASC
      `),
      db.execute(`
        SELECT round,
          COUNT(*) AS total,
          SUM(CASE WHEN is_used = 1 THEN 1 ELSE 0 END) AS used
        FROM voting_codes
        GROUP BY round
      `),
    ]);

    const codeStats = {
      1: { total: 0, used: 0 },
      2: { total: 0, used: 0 },
    };
    for (const row of codeStatsRes.rows) {
      const r = Number(row.round);
      codeStats[r] = { total: Number(row.total), used: Number(row.used ?? 0) };
    }

    res.json({
      db_mode: DB_MODE,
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
    const current = await getSettings();
    const activeRound = req.body.active_round !== undefined ? Number(req.body.active_round) : current.active_round;
    const status = req.body.status !== undefined ? String(req.body.status) : current.status;
    const seatsCount = req.body.seats_count !== undefined ? Number(req.body.seats_count) : current.seats_count;

    if (![1, 2].includes(activeRound)) {
      return res.status(400).json({ error: 'INVALID_ROUND' });
    }
    if (!['waiting', 'open', 'closed'].includes(status)) {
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

// Promote Round 1 top winners (>0 votes, up to seats_count) into Round 2 + optionally generate R2 codes
router.post('/advance-round-2', async (req, res) => {
  try {
    const r1 = await getResultsData(1);
    const winners = r1.candidates.filter((c) => c.qualified);

    if (winners.length === 0) {
      return res.status(400).json({ error: 'NO_ROUND1_WINNERS' });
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

    const generatedCodes = [];
    if (generateCodes) {
      const existingR2 = await db.execute('SELECT COUNT(*) AS cnt FROM voting_codes WHERE round = 2');
      if (Number(existingR2.rows[0]?.cnt ?? 0) === 0) {
        const usedSet = new Set();
        for (let i = 0; i < winners.length; i++) {
          let code;
          do {
            code = `MVU2-${generateRandomToken(4)}`;
          } while (usedSet.has(code));
          usedSet.add(code);
          const label = `EC Member #${i + 1}`;
          generatedCodes.push({ code, label });
          stmts.push({
            sql: `INSERT INTO voting_codes (code, round, label) VALUES (?, 2, ?)`,
            args: [code, label],
          });
        }
      }
    }

    await db.batch(stmts, 'write');
    broadcastUpdate('results');

    res.json({
      promoted_count: winners.length,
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
      in_round_2 = false,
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
    await db.execute({ sql: 'DELETE FROM votes WHERE candidate_id = ?', args: [id] });
    await db.execute({ sql: 'DELETE FROM candidates WHERE id = ?', args: [id] });
    broadcastUpdate('results');
    res.json({ ok: true });
  } catch (err) {
    console.error('[ADMIN] DELETE /candidates error:', err);
    res.status(500).json({ error: 'SERVER_ERROR' });
  }
});

// Voting Codes management
router.get('/codes', async (req, res) => {
  try {
    const round = req.query.round ? Number(req.query.round) : null;
    const sql =
      round === 1 || round === 2
        ? 'SELECT id, code, round, label, is_used, used_at, created_at FROM voting_codes WHERE round = ? ORDER BY is_used ASC, id DESC'
        : 'SELECT id, code, round, label, is_used, used_at, created_at FROM voting_codes ORDER BY round ASC, is_used ASC, id DESC';

    const result = await db.execute(round === 1 || round === 2 ? { sql, args: [round] } : sql);
    res.json({
      codes: result.rows.map((r) => ({
        id: Number(r.id),
        code: String(r.code),
        round: Number(r.round),
        label: String(r.label || ''),
        is_used: Number(r.is_used) === 1,
        used_at: r.used_at ? String(r.used_at) : null,
        created_at: String(r.created_at),
      })),
    });
  } catch (err) {
    console.error('[ADMIN] GET /codes error:', err);
    res.status(500).json({ error: 'SERVER_ERROR' });
  }
});

router.post('/codes/generate', async (req, res) => {
  try {
    const round = Number(req.body?.round ?? 1);
    const count = Math.min(Math.max(Number(req.body?.count ?? 10), 1), 500);
    const prefix = String(req.body?.prefix || (round === 1 ? 'MVU1' : 'MVU2'))
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 8);
    const label = String(req.body?.label || '').trim().slice(0, 60);

    if (![1, 2].includes(round)) {
      return res.status(400).json({ error: 'INVALID_ROUND' });
    }

    const existingRes = await db.execute('SELECT code FROM voting_codes');
    const existing = new Set(existingRes.rows.map((r) => String(r.code)));

    const newCodes = [];
    const stmts = [];
    let attempts = 0;

    while (newCodes.length < count && attempts < count * 10) {
      attempts++;
      const candidateCode = `${prefix}-${generateRandomToken(5)}`;
      if (existing.has(candidateCode)) continue;
      existing.add(candidateCode);
      newCodes.push(candidateCode);
      stmts.push({
        sql: 'INSERT INTO voting_codes (code, round, label) VALUES (?, ?, ?)',
        args: [candidateCode, round, label],
      });
    }

    await db.batch(stmts, 'write');
    broadcastUpdate('results');
    res.status(201).json({ count: newCodes.length, codes: newCodes });
  } catch (err) {
    console.error('[ADMIN] POST /codes/generate error:', err);
    res.status(500).json({ error: 'SERVER_ERROR' });
  }
});

router.delete('/codes/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const result = await db.execute({
      sql: 'DELETE FROM voting_codes WHERE id = ? AND is_used = 0',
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
router.post('/reset-round', async (req, res) => {
  try {
    const round = Number(req.body?.round);
    if (![1, 2].includes(round)) {
      return res.status(400).json({ error: 'INVALID_ROUND' });
    }
    if (req.body?.confirm !== 'RESET') {
      return res.status(400).json({ error: 'CONFIRMATION_REQUIRED' });
    }

    const stmts = [
      { sql: 'DELETE FROM votes WHERE round = ?', args: [round] },
      { sql: 'UPDATE voting_codes SET is_used = 0, used_at = NULL WHERE round = ?', args: [round] },
    ];
    if (round === 1) {
      stmts.push({ sql: 'UPDATE candidates SET in_round_2 = 0', args: [] });
    }
    await db.batch(stmts, 'write');
    broadcastUpdate('results');
    res.json({ ok: true, round });
  } catch (err) {
    console.error('[ADMIN] reset-round error:', err);
    res.status(500).json({ error: 'SERVER_ERROR' });
  }
});

export default router;
