import crypto from 'node:crypto';
import { Router } from 'express';
import { db, getSettings, getResultsData, computeCodeTag, ROUND2_POSITIONS } from '../db.js';
import { isLocalhostRequest } from '../envMode.js';
import { registerSseClient, broadcastUpdate } from '../sse.js';

const router = Router();

function normalizeCode(raw) {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
}

// Public guest payload: active round settings + eligible candidates
router.get('/election', async (req, res) => {
  try {
    const settings = await getSettings();
    const useTestCodes = isLocalhostRequest(req);
    const eligibilityCol = settings.active_round === 1 ? 'in_round_1' : 'in_round_2';
    const votesTable = useTestCodes ? 'test_votes' : 'votes';

    const [candRes, countRes] = await Promise.all([
      db.execute(
        `SELECT id, ballot_number, name_km, name_en, generation_km, generation_en,
                role_km, role_en, bio_km, bio_en, photo_url
         FROM candidates
         WHERE ${eligibilityCol} = 1
         ORDER BY ballot_number ASC`
      ),
      db.execute({
        sql:
          settings.active_round === 2
            ? `SELECT COUNT(DISTINCT receipt_hash) AS votes_cast FROM ${votesTable} WHERE round = ?`
            : `SELECT COUNT(*) AS votes_cast FROM ${votesTable} WHERE round = ?`,
        args: [settings.active_round],
      }),
    ]);

    res.json({
      settings,
      is_test_mode: useTestCodes,
      votes_cast: Number(countRes.rows[0]?.votes_cast ?? 0),
      candidates: candRes.rows.map((r) => ({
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
      })),
    });
  } catch (err) {
    console.error('[API] GET /election error:', err);
    res.status(500).json({ error: 'SERVER_ERROR' });
  }
});

// Verify voting code before guest picks candidate
router.post('/verify-code', async (req, res) => {
  try {
    const code = normalizeCode(req.body?.code);
    if (!code) {
      return res.status(400).json({ valid: false, reason: 'CODE_REQUIRED' });
    }

    const settings = await getSettings();
    if (settings.status === 'not_started') {
      return res.json({ valid: false, reason: 'ELECTION_NOT_STARTED', round: null });
    }
    if (settings.status === 'waiting') {
      return res.json({ valid: false, reason: 'ELECTION_WAITING', round: settings.active_round });
    }
    if (settings.status === 'closed') {
      return res.json({ valid: false, reason: 'ELECTION_CLOSED', round: settings.active_round });
    }

    const useTestCodes = isLocalhostRequest(req);

    if (settings.active_round === 1) {
      const codeRes = useTestCodes
        ? await db.execute({
            sql: 'SELECT id, is_used, used_at, label FROM voting_codes WHERE code = ? AND round = 1',
            args: [code],
          })
        : await db.execute({
            sql: `SELECT c.id, c.is_used, a.attendee_name, a.search_alias
                  FROM official_codes c
                  LEFT JOIN official_code_attendees a ON a.code_id = c.id
                  WHERE c.code = ?`,
            args: [code],
          });
      const row = codeRes.rows[0];
      if (!row) {
        const r2Check = await db.execute({
          sql: 'SELECT id FROM voting_codes WHERE code = ? AND round = 2 AND is_test = ?',
          args: [code, useTestCodes ? 1 : 0],
        });
        if (r2Check.rows[0]) {
          return res.json({
            valid: false,
            reason: 'CODE_WRONG_ROUND',
            code_round: 2,
            active_round: 1,
          });
        }
        return res.json({ valid: false, reason: 'CODE_INVALID' });
      }
      if (Number(row.is_used) === 1) {
        return res.json({
          valid: false,
          reason: 'CODE_ALREADY_USED',
          used_at: row.used_at ? String(row.used_at) : null,
        });
      }
      const voterName = useTestCodes
        ? row.label
          ? String(row.label)
          : null
        : row.attendee_name
        ? String(row.attendee_name)
        : null;
      const voterAlias = !useTestCodes && row.search_alias ? String(row.search_alias) : null;
      return res.json({
        valid: true,
        round: 1,
        voter_name: voterName,
        voter_alias: voterAlias,
      });
    }

    // Round 2 codes live in voting_codes (round = 2), isolated by is_test between localhost & prod
    const codeRes = await db.execute({
      sql: `SELECT vc.round, vc.is_used, vc.used_at, vc.label, vc.candidate_id,
                   c.name_km, c.name_en
            FROM voting_codes vc
            LEFT JOIN candidates c ON c.id = vc.candidate_id
            WHERE vc.code = ? AND vc.round = 2 AND vc.is_test = ?`,
      args: [code, useTestCodes ? 1 : 0],
    });

    const row = codeRes.rows[0];
    if (!row) {
      const r1Check = useTestCodes
        ? await db.execute({
            sql: 'SELECT id FROM voting_codes WHERE code = ? AND round = 1',
            args: [code],
          })
        : await db.execute({
            sql: 'SELECT id FROM official_codes WHERE code = ?',
            args: [code],
          });
      if (r1Check.rows[0]) {
        return res.json({
          valid: false,
          reason: 'CODE_WRONG_ROUND',
          code_round: 1,
          active_round: 2,
        });
      }
      return res.json({ valid: false, reason: 'CODE_INVALID' });
    }

    if (Number(row.is_used) === 1) {
      return res.json({
        valid: false,
        reason: 'CODE_ALREADY_USED',
        used_at: row.used_at ? String(row.used_at) : null,
      });
    }

    return res.json({
      valid: true,
      round: 2,
      voter_name: row.name_km ? String(row.name_km) : row.label ? String(row.label) : null,
      voter_alias: row.name_en ? String(row.name_en) : null,
      voter_candidate_id: row.candidate_id != null ? Number(row.candidate_id) : null,
    });
  } catch (err) {
    console.error('[API] POST /verify-code error:', err);
    res.status(500).json({ valid: false, reason: 'SERVER_ERROR' });
  }
});

// Atomic, anonymous ballot submission
router.post('/vote', async (req, res) => {
  try {
    const code = normalizeCode(req.body?.code);

    if (!code) {
      return res.status(400).json({ error: 'CODE_REQUIRED' });
    }

    const settings = await getSettings();
    if (settings.status === 'not_started') {
      return res.status(403).json({ error: 'ELECTION_NOT_STARTED' });
    }
    if (settings.status === 'waiting') {
      return res.status(403).json({ error: 'ELECTION_WAITING' });
    }
    if (settings.status === 'closed') {
      return res.status(403).json({ error: 'ELECTION_CLOSED' });
    }

    const round = settings.active_round;
    const receiptHash = `MVU-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const votedAt = new Date().toISOString();
    const useTestCodes = isLocalhostRequest(req);
    const votesTable = useTestCodes ? 'test_votes' : 'votes';

    // ROUND 2: 3 separate role picks (President, Vice President, Secretary General),
    // must be 3 distinct eligible candidates, and voter cannot vote for themselves.
    if (round === 2) {
      const rawSel = req.body?.selections;
      const roleIds = {};
      for (const pos of ROUND2_POSITIONS) {
        const val = Number(rawSel?.[pos]);
        if (!Number.isInteger(val) || val <= 0) {
          return res.status(400).json({ error: 'SELECTIONS_REQUIRED' });
        }
        roleIds[pos] = val;
      }

      const selectedList = ROUND2_POSITIONS.map((pos) => roleIds[pos]);
      if (new Set(selectedList).size !== ROUND2_POSITIONS.length) {
        return res.status(400).json({ error: 'DUPLICATE_CANDIDATE_SELECTION' });
      }

      const candRes = await db.execute({
        sql: `SELECT id, ballot_number, name_km, name_en, photo_url
              FROM candidates
              WHERE in_round_2 = 1 AND id IN (?, ?, ?)`,
        args: selectedList,
      });

      const candById = new Map(candRes.rows.map((r) => [Number(r.id), r]));
      if (candById.size !== ROUND2_POSITIONS.length) {
        return res.status(400).json({ error: 'CANDIDATE_NOT_ELIGIBLE' });
      }

      const tx = await db.transaction('write');
      try {
        const r2CodeRes = await tx.execute({
          sql: 'SELECT id, is_used, candidate_id FROM voting_codes WHERE code = ? AND round = 2 AND is_test = ?',
          args: [code, useTestCodes ? 1 : 0],
        });
        const r2Row = r2CodeRes.rows[0];
        if (!r2Row) {
          const r1Found = useTestCodes
            ? await tx.execute({
                sql: 'SELECT id FROM voting_codes WHERE code = ? AND round = 1',
                args: [code],
              })
            : await tx.execute({
                sql: 'SELECT id FROM official_codes WHERE code = ?',
                args: [code],
              });
          await tx.rollback();
          if (r1Found.rows[0]) {
            return res.status(400).json({
              error: 'CODE_WRONG_ROUND',
              code_round: 1,
              active_round: 2,
            });
          }
          return res.status(400).json({ error: 'CODE_INVALID' });
        }

        if (Number(r2Row.is_used) === 1) {
          await tx.rollback();
          return res.status(409).json({ error: 'CODE_ALREADY_USED' });
        }

        if (r2Row.candidate_id != null && selectedList.includes(Number(r2Row.candidate_id))) {
          await tx.rollback();
          return res.status(400).json({ error: 'CANNOT_VOTE_FOR_SELF' });
        }

        const updateRes = await tx.execute({
          sql: `UPDATE voting_codes
                SET is_used = 1, used_at = ?
                WHERE code = ? AND round = 2 AND is_test = ? AND is_used = 0`,
          args: [votedAt, code, useTestCodes ? 1 : 0],
        });

        if (updateRes.rowsAffected !== 1) {
          await tx.rollback();
          return res.status(409).json({ error: 'CODE_ALREADY_USED' });
        }

        const codeTag = computeCodeTag(code, 2);
        for (const pos of ROUND2_POSITIONS) {
          await tx.execute({
            sql: `INSERT INTO ${votesTable} (round, candidate_id, position, receipt_hash, code_tag, created_at)
                  VALUES (2, ?, ?, ?, ?, ?)`,
            args: [roleIds[pos], pos, receiptHash, codeTag, votedAt],
          });
        }

        await tx.commit();
      } catch (txErr) {
        try {
          await tx.rollback();
        } catch {
          // already rolled back
        }
        throw txErr;
      }

      broadcastUpdate('results');

      const formatCand = (r) => ({
        id: Number(r.id),
        ballot_number: Number(r.ballot_number),
        name_km: String(r.name_km),
        name_en: String(r.name_en),
        photo_url: String(r.photo_url || ''),
      });

      return res.status(201).json({
        success: true,
        receipt_hash: receiptHash,
        round: 2,
        voted_at: votedAt,
        selections: {
          president: formatCand(candById.get(roleIds.president)),
          vice_president: formatCand(candById.get(roleIds.vice_president)),
          secretary_general: formatCand(candById.get(roleIds.secretary_general)),
        },
      });
    }

    // ROUND 1: single candidate vote
    const candidateId = Number(req.body?.candidateId);
    if (!Number.isInteger(candidateId) || candidateId <= 0) {
      return res.status(400).json({ error: 'CANDIDATE_REQUIRED' });
    }

    const candRes = await db.execute({
      sql: `SELECT id, ballot_number, name_km, name_en, photo_url
            FROM candidates
            WHERE id = ? AND in_round_1 = 1`,
      args: [candidateId],
    });

    const candidate = candRes.rows[0];
    if (!candidate) {
      return res.status(400).json({ error: 'CANDIDATE_NOT_ELIGIBLE' });
    }

    const tx = await db.transaction('write');
    try {
      const updateRes = !useTestCodes
        ? await tx.execute({
            sql: `UPDATE official_codes
                  SET is_used = 1
                  WHERE code = ? AND is_used = 0`,
            args: [code],
          })
        : await tx.execute({
            sql: `UPDATE voting_codes
                  SET is_used = 1, used_at = ?
                  WHERE code = ? AND round = 1 AND is_used = 0`,
            args: [votedAt, code],
          });

      if (updateRes.rowsAffected !== 1) {
        const r1Found = useTestCodes
          ? await tx.execute({
              sql: 'SELECT is_used FROM voting_codes WHERE code = ? AND round = 1',
              args: [code],
            })
          : await tx.execute({
              sql: 'SELECT is_used FROM official_codes WHERE code = ?',
              args: [code],
            });
        if (r1Found.rows[0]) {
          await tx.rollback();
          return res.status(409).json({ error: 'CODE_ALREADY_USED' });
        }
        const r2Found = await tx.execute({
          sql: 'SELECT id FROM voting_codes WHERE code = ? AND round = 2 AND is_test = ?',
          args: [code, useTestCodes ? 1 : 0],
        });
        await tx.rollback();
        if (r2Found.rows[0]) {
          return res.status(400).json({
            error: 'CODE_WRONG_ROUND',
            code_round: 2,
            active_round: 1,
          });
        }
        return res.status(400).json({ error: 'CODE_INVALID' });
      }

      // Salted HMAC code_tag allows voiding a stolen-code vote without storing plaintext code_id
      const codeTag = computeCodeTag(code, 1);
      await tx.execute({
        sql: `INSERT INTO ${votesTable} (round, candidate_id, position, receipt_hash, code_tag, created_at)
              VALUES (1, ?, 'member', ?, ?, ?)`,
        args: [candidateId, receiptHash, codeTag, votedAt],
      });

      await tx.commit();
    } catch (txErr) {
      try {
        await tx.rollback();
      } catch {
        // already rolled back
      }
      throw txErr;
    }

    // Push live tally to projector displays
    broadcastUpdate('results');

    return res.status(201).json({
      success: true,
      receipt_hash: receiptHash,
      round: 1,
      voted_at: votedAt,
      candidate: {
        id: Number(candidate.id),
        ballot_number: Number(candidate.ballot_number),
        name_km: String(candidate.name_km),
        name_en: String(candidate.name_en),
        photo_url: String(candidate.photo_url || ''),
      },
    });
  } catch (err) {
    console.error('[API] POST /vote error:', err);
    res.status(500).json({ error: 'SERVER_ERROR' });
  }
});

// Live results snapshot
router.get('/results', async (req, res) => {
  try {
    const useTestCodes = isLocalhostRequest(req);
    const qRound = req.query.round ? Number(req.query.round) : undefined;
    const data = await getResultsData(qRound === 1 || qRound === 2 ? qRound : undefined, {
      useTestCodes,
    });
    res.json(data);
  } catch (err) {
    console.error('[API] GET /results error:', err);
    res.status(500).json({ error: 'SERVER_ERROR' });
  }
});

// Real-time Server-Sent Events stream for persistent Node hosts (Vercel uses fast polling)
router.get('/results/stream', async (req, res) => {
  if (process.env.VERCEL) {
    return res.status(204).end();
  }
  const useTestCodes = isLocalhostRequest(req);
  const qRound = req.query.round ? Number(req.query.round) : null;
  const requestedRound = qRound === 1 || qRound === 2 ? qRound : null;

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  registerSseClient(res, requestedRound, useTestCodes);

  try {
    const initial = await getResultsData(requestedRound ?? undefined, { useTestCodes });
    res.write(`event: results\ndata: ${JSON.stringify(initial)}\n\n`);
  } catch (err) {
    console.error('[SSE] Initial snapshot error:', err);
  }
});

export default router;
