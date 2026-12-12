import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createClient } from '@libsql/client';
import { SEED_CANDIDATES, SEED_R1_CODES } from './seed.js';

const tursoUrl = (process.env.TURSO_DATABASE_URL || '').trim();
const tursoToken = (process.env.TURSO_AUTH_TOKEN || '').trim();

let dbUrl;
let dbMode;

if (tursoUrl) {
  dbUrl = tursoUrl;
  dbMode = tursoUrl.startsWith('file:') ? 'local-sqlite' : 'turso';
} else {
  const dataDir = process.env.VERCEL
    ? path.join(os.tmpdir(), 'mvu-election-data')
    : path.resolve(process.cwd(), 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  dbUrl = `file:${path.join(dataDir, 'election.db')}`;
  dbMode = 'local-sqlite';
  if (process.env.VERCEL) {
    console.warn('[DB] WARNING: TURSO_DATABASE_URL is not set on Vercel; falling back to ephemeral /tmp SQLite.');
  }
}

export const db = createClient({
  url: dbUrl,
  ...(tursoToken ? { authToken: tursoToken } : {}),
});

export const DB_MODE = dbMode;

export const ROUND2_POSITIONS = ['president', 'vice_president', 'secretary_general'];

export function computeCodeTag(code, round) {
  const normalized = String(code || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
  const secret =
    process.env.CODE_TAG_SECRET ||
    process.env.TURSO_AUTH_TOKEN ||
    process.env.ADMIN_PASSCODE ||
    'mvu2026-code-tag';
  return crypto
    .createHmac('sha256', `mvu-vote-tag-v1:${secret}`)
    .update(`${round}:${normalized}`)
    .digest('hex');
}

async function ensureColumn(table, name, definition) {
  const hasColumn = async () => (await db.execute(`PRAGMA table_info(${table})`)).rows.some((column) => column.name === name);
  if (await hasColumn()) return;
  try {
    await db.execute(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
  } catch (error) {
    // Multiple serverless instances can run the migration concurrently.
    if (!(await hasColumn())) throw error;
  }
}

async function ensureSettingsStatusCheck() {
  const res = await db.execute(
    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'election_settings'"
  );
  const ddl = String(res.rows[0]?.sql || '');
  if (!ddl || ddl.includes('not_started')) return;

  try {
    await db.batch(
      [
        `CREATE TABLE IF NOT EXISTS election_settings_v2 (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          active_round INTEGER NOT NULL DEFAULT 1,
          status TEXT NOT NULL DEFAULT 'not_started' CHECK (status IN ('not_started', 'waiting', 'open', 'closed')),
          seats_count INTEGER NOT NULL DEFAULT 11,
          title_km TEXT NOT NULL,
          title_en TEXT NOT NULL,
          event_date_km TEXT NOT NULL,
          event_date_en TEXT NOT NULL,
          venue_km TEXT NOT NULL,
          venue_en TEXT NOT NULL,
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        )`,
        `INSERT OR REPLACE INTO election_settings_v2 (
          id, active_round, status, seats_count,
          title_km, title_en, event_date_km, event_date_en, venue_km, venue_en, updated_at
        )
        SELECT id, active_round, status, seats_count,
               title_km, title_en, event_date_km, event_date_en, venue_km, venue_en, updated_at
        FROM election_settings`,
        `DROP TABLE election_settings`,
        `ALTER TABLE election_settings_v2 RENAME TO election_settings`,
      ],
      'write'
    );
  } catch (error) {
    // Allow concurrent serverless cold-start migrations to settle safely
    const verify = await db.execute(
      "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'election_settings'"
    );
    if (!String(verify.rows[0]?.sql || '').includes('not_started')) {
      throw error;
    }
  }
}

export async function initDatabase() {
  await db.batch(
    [
      `CREATE TABLE IF NOT EXISTS election_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        active_round INTEGER NOT NULL DEFAULT 1,
        status TEXT NOT NULL DEFAULT 'not_started' CHECK (status IN ('not_started', 'waiting', 'open', 'closed')),
        seats_count INTEGER NOT NULL DEFAULT 11,
        title_km TEXT NOT NULL,
        title_en TEXT NOT NULL,
        event_date_km TEXT NOT NULL,
        event_date_en TEXT NOT NULL,
        venue_km TEXT NOT NULL,
        venue_en TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      )`,
      `CREATE TABLE IF NOT EXISTS candidates (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ballot_number INTEGER NOT NULL UNIQUE,
        name_km TEXT NOT NULL,
        name_en TEXT NOT NULL,
        generation_km TEXT NOT NULL DEFAULT '',
        generation_en TEXT NOT NULL DEFAULT '',
        role_km TEXT NOT NULL DEFAULT '',
        role_en TEXT NOT NULL DEFAULT '',
        bio_km TEXT NOT NULL DEFAULT '',
        bio_en TEXT NOT NULL DEFAULT '',
        photo_url TEXT NOT NULL DEFAULT '',
        in_round_1 INTEGER NOT NULL DEFAULT 1,
        in_round_2 INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )`,
      `CREATE TABLE IF NOT EXISTS official_codes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT NOT NULL UNIQUE,
        label TEXT NOT NULL DEFAULT '',
        is_used INTEGER NOT NULL DEFAULT 0 CHECK (is_used IN (0, 1))
      )`,
      `CREATE TABLE IF NOT EXISTS official_code_attendees (
        code_id INTEGER PRIMARY KEY REFERENCES official_codes(id) ON DELETE CASCADE,
        attendee_number INTEGER CHECK (attendee_number > 0),
        attendee_name TEXT NOT NULL,
        search_alias TEXT NOT NULL DEFAULT '',
        organization TEXT NOT NULL CHECK (organization IN ('Unlisted', 'MVU'))
      )`,
      `CREATE TABLE IF NOT EXISTS voting_codes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT NOT NULL UNIQUE,
        round INTEGER NOT NULL DEFAULT 1 CHECK (round IN (1, 2)),
        label TEXT NOT NULL DEFAULT '',
        candidate_id INTEGER REFERENCES candidates(id) ON DELETE SET NULL,
        is_test INTEGER NOT NULL DEFAULT 0 CHECK (is_test IN (0, 1)),
        is_used INTEGER NOT NULL DEFAULT 0,
        used_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )`,
      `CREATE TABLE IF NOT EXISTS votes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        round INTEGER NOT NULL CHECK (round IN (1, 2)),
        candidate_id INTEGER NOT NULL,
        position TEXT NOT NULL DEFAULT 'member',
        receipt_hash TEXT NOT NULL,
        code_tag TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE
      )`,
      `CREATE TABLE IF NOT EXISTS test_votes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        round INTEGER NOT NULL CHECK (round IN (1, 2)),
        candidate_id INTEGER NOT NULL,
        position TEXT NOT NULL DEFAULT 'member',
        receipt_hash TEXT NOT NULL,
        code_tag TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE
      )`,
      `CREATE INDEX IF NOT EXISTS idx_votes_round_candidate ON votes(round, candidate_id)`,
      `CREATE INDEX IF NOT EXISTS idx_test_votes_round_candidate ON test_votes(round, candidate_id)`,
      `CREATE INDEX IF NOT EXISTS idx_codes_round_used ON voting_codes(round, is_used)`,
      `CREATE INDEX IF NOT EXISTS idx_official_codes_used ON official_codes(is_used)`,
    ],
    'write'
  );

  await ensureSettingsStatusCheck();
  await ensureColumn('official_code_attendees', 'attendee_number', 'INTEGER CHECK (attendee_number > 0)');
  await ensureColumn('official_codes', 'label', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn('voting_codes', 'candidate_id', 'INTEGER');
  await ensureColumn('voting_codes', 'is_test', 'INTEGER NOT NULL DEFAULT 0');
  await ensureColumn('votes', 'code_tag', 'TEXT');
  await ensureColumn('test_votes', 'code_tag', 'TEXT');
  await ensureColumn('votes', 'position', "TEXT NOT NULL DEFAULT 'member'");
  await ensureColumn('test_votes', 'position', "TEXT NOT NULL DEFAULT 'member'");
  await db.batch(
    [
      'CREATE INDEX IF NOT EXISTS idx_votes_round_code_tag ON votes(round, code_tag)',
      'CREATE INDEX IF NOT EXISTS idx_test_votes_round_code_tag ON test_votes(round, code_tag)',
      'CREATE INDEX IF NOT EXISTS idx_votes_round_position_candidate ON votes(round, position, candidate_id)',
      'CREATE INDEX IF NOT EXISTS idx_test_votes_round_position_candidate ON test_votes(round, position, candidate_id)',
      'CREATE INDEX IF NOT EXISTS idx_voting_codes_round_candidate ON voting_codes(round, candidate_id)',
      'CREATE INDEX IF NOT EXISTS idx_voting_codes_round_test ON voting_codes(round, is_test)',
    ],
    'write'
  );

  // Ensure singleton settings row exists (initial state: not_started)
  await db.execute({
    sql: `INSERT OR IGNORE INTO election_settings (
      id, active_round, status, seats_count,
      title_km, title_en, event_date_km, event_date_en, venue_km, venue_en
    ) VALUES (1, 1, 'not_started', 11, ?, ?, ?, ?, ?, ?)`,
    args: [
      'ការបោះឆ្នោតជ្រើសរើសគណៈកម្មាធិការប្រតិបត្តិ MVUAC ២០២៦',
      'MVUAC Executive Committee Election 2026',
      'ថ្ងៃសៅរ៍ ទី១២ ខែធ្នូ ឆ្នាំ២០២៦',
      'Saturday, December 12, 2026',
      'ភោជនីយដ្ឋាន សាគូរ៉ា ប៊ូហ្វេ ជាន់ទី២ រតនាផ្លាហ្សា',
      'Sakura Buffet, 2nd Floor, Ratana Plaza',
    ],
  });

  // Seed mock candidates and sample voting codes only if fresh database
  const existingCandidates = await db.execute('SELECT COUNT(*) AS cnt FROM candidates');
  const count = Number(existingCandidates.rows[0]?.cnt ?? 0);

  if (count === 0) {
    const stmts = SEED_CANDIDATES.map((c) => ({
      sql: `INSERT INTO candidates (
        ballot_number, name_km, name_en, generation_km, generation_en,
        role_km, role_en, bio_km, bio_en, photo_url, in_round_1, in_round_2
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1)`,
      args: [
        c.ballot_number,
        c.name_km,
        c.name_en,
        c.generation_km,
        c.generation_en,
        c.role_km,
        c.role_en,
        c.bio_km,
        c.bio_en,
        c.photo_url || '',
      ],
    }));

    await db.batch(stmts, 'write');
    console.log(`[DB] Seeded ${SEED_CANDIDATES.length} candidates.`);
  }

  // Always ensure Round 1 test codes exist in voting_codes for localhost testing
  // (never writes demo codes into production `official_codes`)
  const existingTestCodes = await db.execute(
    'SELECT COUNT(*) AS cnt FROM voting_codes WHERE round = 1'
  );
  if (Number(existingTestCodes.rows[0]?.cnt ?? 0) === 0) {
    await db.batch(
      SEED_R1_CODES.map((item) => ({
        sql: `INSERT OR IGNORE INTO voting_codes (code, round, label, is_test) VALUES (?, 1, ?, 1)`,
        args: [item.code, item.label],
      })),
      'write'
    );
    console.log(`[DB] Seeded ${SEED_R1_CODES.length} localhost test R1 codes into voting_codes.`);
  }

  // Always ensure Round 2 localhost test codes exist (isolated via is_test = 1 so localhost never touches official ROUND2 codes)
  const existingR2TestCodes = await db.execute(
    'SELECT COUNT(*) AS cnt FROM voting_codes WHERE round = 2 AND is_test = 1'
  );
  if (Number(existingR2TestCodes.rows[0]?.cnt ?? 0) === 0) {
    const allCands = (
      await db.execute('SELECT id, ballot_number, name_km FROM candidates ORDER BY ballot_number ASC')
    ).rows;
    if (allCands.length > 0) {
      await db.batch(
        allCands.map((c) => ({
          sql: `INSERT OR IGNORE INTO voting_codes (code, round, label, candidate_id, is_test)
                VALUES (?, 2, ?, ?, 1)`,
          args: [`ROUND2-TEST${Number(c.ballot_number)}`, String(c.name_km), Number(c.id)],
        })),
        'write'
      );
      console.log(`[DB] Seeded ${allCands.length} localhost test R2 codes into voting_codes.`);
    }
  }
}

export async function getSettings() {
  const res = await db.execute('SELECT * FROM election_settings WHERE id = 1');
  const row = res.rows[0];
  if (!row) return null;
  return {
    active_round: Number(row.active_round),
    status: String(row.status),
    seats_count: Number(row.seats_count),
    title_km: String(row.title_km),
    title_en: String(row.title_en),
    event_date_km: String(row.event_date_km),
    event_date_en: String(row.event_date_en),
    venue_km: String(row.venue_km),
    venue_en: String(row.venue_en),
    updated_at: String(row.updated_at),
  };
}

export async function getResultsData(requestedRound, { useTestCodes = false } = {}) {
  const settings = await getSettings();
  const round = requestedRound === 1 || requestedRound === 2 ? requestedRound : settings.active_round;
  const eligibilityCol = round === 1 ? 'in_round_1' : 'in_round_2';
  const votesTable = useTestCodes ? 'test_votes' : 'votes';

  const [candRes, codeRes, posRes, ballotCountRes] = await Promise.all([
    db.execute({
      sql: `
        SELECT
          c.id,
          c.ballot_number,
          c.name_km,
          c.name_en,
          c.generation_km,
          c.generation_en,
          c.role_km,
          c.role_en,
          c.bio_km,
          c.bio_en,
          c.photo_url,
          c.in_round_1,
          c.in_round_2,
          COUNT(v.id) AS vote_count
        FROM candidates c
        LEFT JOIN ${votesTable} v ON v.candidate_id = c.id AND v.round = ?
        WHERE c.${eligibilityCol} = 1
        GROUP BY c.id
        ORDER BY vote_count DESC, c.ballot_number ASC
      `,
      args: [round],
    }),
    round === 1 && !useTestCodes
      ? db.execute(`
          SELECT
            COUNT(*) AS total_codes,
            SUM(CASE WHEN is_used = 1 THEN 1 ELSE 0 END) AS used_codes
          FROM official_codes
        `)
      : round === 2
      ? db.execute({
          sql: `
            SELECT
              COUNT(*) AS total_codes,
              SUM(CASE WHEN is_used = 1 THEN 1 ELSE 0 END) AS used_codes
            FROM voting_codes
            WHERE round = 2 AND is_test = ?
          `,
          args: [useTestCodes ? 1 : 0],
        })
      : db.execute({
          sql: `
            SELECT
              COUNT(*) AS total_codes,
              SUM(CASE WHEN is_used = 1 THEN 1 ELSE 0 END) AS used_codes
            FROM voting_codes
            WHERE round = 1
          `,
          args: [],
        }),
    round === 2
      ? db.execute({
          sql: `
            SELECT candidate_id, position, COUNT(*) AS vote_count
            FROM ${votesTable}
            WHERE round = 2
            GROUP BY candidate_id, position
          `,
          args: [],
        })
      : Promise.resolve({ rows: [] }),
    round === 2
      ? db.execute({
          sql: `SELECT COUNT(DISTINCT receipt_hash) AS ballots_cast FROM ${votesTable} WHERE round = 2`,
          args: [],
        })
      : Promise.resolve({ rows: [] }),
  ]);

  const posVoteMap = new Map();
  if (round === 2) {
    for (const r of posRes.rows) {
      const cid = Number(r.candidate_id);
      const pos = String(r.position || 'member');
      posVoteMap.set(`${cid}:${pos}`, Number(r.vote_count));
    }
  }

  const rawCandidates = candRes.rows.map((r) => {
    const id = Number(r.id);
    const presidentVotes = round === 2 ? posVoteMap.get(`${id}:president`) || 0 : 0;
    const vicePresidentVotes = round === 2 ? posVoteMap.get(`${id}:vice_president`) || 0 : 0;
    const secretaryGeneralVotes = round === 2 ? posVoteMap.get(`${id}:secretary_general`) || 0 : 0;
    return {
      id,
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
      votes: Number(r.vote_count),
      ...(round === 2
        ? {
            president_votes: presidentVotes,
            vice_president_votes: vicePresidentVotes,
            secretary_general_votes: secretaryGeneralVotes,
          }
        : {}),
    };
  });

  const totalRoleVotes = rawCandidates.reduce((sum, c) => sum + c.votes, 0);
  const ballotsCast =
    round === 2 ? Number(ballotCountRes.rows[0]?.ballots_cast ?? 0) : totalRoleVotes;
  const totalCodes = Number(codeRes.rows[0]?.total_codes ?? 0);
  const usedCodes = Number(codeRes.rows[0]?.used_codes ?? 0);
  const seats = settings.seats_count;

  if (round === 2) {
    const positions = {};
    const rolesByCandidate = new Map();

    for (const pos of ROUND2_POSITIONS) {
      const key = `${pos}_votes`;
      const sorted = [...rawCandidates].sort(
        (a, b) => (b[key] || 0) - (a[key] || 0) || a.ballot_number - b.ballot_number
      );
      const posTotal = sorted.reduce((sum, c) => sum + (c[key] || 0), 0);
      let curRank = 0;
      let prevV = -1;
      const rankedPos = sorted.map((c, idx) => {
        const v = c[key] || 0;
        if (v !== prevV) {
          curRank = idx + 1;
          prevV = v;
        }
        return {
          ...c,
          votes: v,
          position: idx + 1,
          rank: curRank,
          percentage: posTotal > 0 ? Number(((v / posTotal) * 100).toFixed(1)) : 0,
        };
      });

      const tieForFirst =
        rankedPos.length > 1 && rankedPos[0].votes > 0 && rankedPos[0].votes === rankedPos[1].votes;

      const withAwards = rankedPos.map((c, idx) => {
        const elected = c.votes > 0 && idx === 0 && !tieForFirst;
        const tiedForFirst = c.votes > 0 && c.rank === 1 && tieForFirst;
        if (elected || tiedForFirst) {
          const list = rolesByCandidate.get(c.id) || [];
          list.push(elected ? pos : `${pos}_tie`);
          rolesByCandidate.set(c.id, list);
        }
        return {
          ...c,
          elected,
          tied_for_first: tiedForFirst,
        };
      });

      positions[pos] = {
        key: pos,
        total_votes: posTotal,
        tie_for_first: tieForFirst,
        winner: withAwards[0]?.elected ? withAwards[0] : null,
        candidates: withAwards,
      };
    }

    let curRank = 0;
    let prevV = -1;
    const candidates = rawCandidates.map((c, idx) => {
      if (c.votes !== prevV) {
        curRank = idx + 1;
        prevV = c.votes;
      }
      const rolesAwarded = rolesByCandidate.get(c.id) || [];
      return {
        ...c,
        position: idx + 1,
        rank: curRank,
        percentage: totalRoleVotes > 0 ? Number(((c.votes / totalRoleVotes) * 100).toFixed(1)) : 0,
        qualified: rolesAwarded.length > 0,
        role_awarded: rolesAwarded[0] || null,
        roles_awarded: rolesAwarded,
      };
    });

    return {
      settings,
      round: 2,
      total_votes: ballotsCast,
      total_ballots: ballotsCast,
      total_role_votes: totalRoleVotes,
      total_codes: totalCodes,
      used_codes: usedCodes,
      turnout_percent: totalCodes > 0 ? Number(((usedCodes / totalCodes) * 100).toFixed(1)) : 0,
      ties: {
        round1_cutoff: false,
        round2_president: positions.president.tie_for_first,
        round2_vice_president: positions.vice_president.tie_for_first,
        round2_secretary_general: positions.secretary_general.tie_for_first,
      },
      positions,
      candidates,
      serverless: Boolean(process.env.VERCEL),
      updated_at: new Date().toISOString(),
    };
  }

  // Round 1 competition ranking (1, 2, 2, 4...) for transparency
  let currentRank = 0;
  let prevVotes = -1;
  const ranked = rawCandidates.map((c, idx) => {
    if (c.votes !== prevVotes) {
      currentRank = idx + 1;
      prevVotes = c.votes;
    }
    const percentage = totalRoleVotes > 0 ? Number(((c.votes / totalRoleVotes) * 100).toFixed(1)) : 0;
    return {
      ...c,
      position: idx + 1,
      rank: currentRank,
      percentage,
    };
  });

  // Detect cutoff tie in Round 1 (pos seats vs pos seats+1)
  const r1TieAtCutoff =
    ranked.length > seats &&
    ranked[seats - 1].votes > 0 &&
    ranked[seats - 1].votes === ranked[seats].votes;

  const candidates = ranked.map((c) => ({
    ...c,
    // Official MVUAC rule: top N with >0 votes win; candidates with 0 votes are NOT selected
    qualified: c.votes > 0 && c.position <= seats,
    role_awarded: null,
  }));

  return {
    settings,
    round: 1,
    total_votes: totalRoleVotes,
    total_codes: totalCodes,
    used_codes: usedCodes,
    turnout_percent: totalCodes > 0 ? Number(((usedCodes / totalCodes) * 100).toFixed(1)) : 0,
    ties: {
      round1_cutoff: r1TieAtCutoff,
      round2_president: false,
      round2_vice_president: false,
      round2_secretary_general: false,
    },
    candidates,
    serverless: Boolean(process.env.VERCEL),
    updated_at: new Date().toISOString(),
  };
}
