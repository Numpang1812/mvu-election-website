import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';

const ADMIN_PASS = 'unit-test-passcode-2026';
const PROD_HOST = 'vote.mvuac.org';

let tmpDir;
let server;
let baseUrl;
let db;

async function api(route, { method = 'GET', body, prod = false, admin = false, passcode } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (prod) headers['x-forwarded-host'] = PROD_HOST;
  if (admin) headers['x-admin-passcode'] = passcode ?? ADMIN_PASS;

  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

describe('MVUAC Election API (isolated SQLite test DB)', () => {
  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mvu-election-test-'));
    const testDbPath = path.join(tmpDir, 'test.db');

    // Override env BEFORE importing db.js so remote Turso in .env is NEVER touched
    process.env.TURSO_DATABASE_URL = pathToFileURL(testDbPath).href;
    process.env.TURSO_AUTH_TOKEN = '';
    process.env.ADMIN_PASSCODE = ADMIN_PASS;
    delete process.env.USE_TEST_CODES;

    const dbMod = await import('../server/db.js');
    const appMod = await import('../server/app.js');

    db = dbMod.db;
    assert.equal(dbMod.DB_MODE, 'local-sqlite', 'Tests must run on isolated local SQLite, not remote Turso');

    await dbMod.initDatabase();

    // Seed 3 sample production official codes into isolated temp DB
    await db.batch(
      [
        { sql: 'INSERT INTO official_codes (code, is_used) VALUES (?, 0)', args: ['OFFCODE01'] },
        { sql: 'INSERT INTO official_codes (code, is_used) VALUES (?, 0)', args: ['OFFCODE02'] },
        { sql: 'INSERT INTO official_codes (code, is_used) VALUES (?, 0)', args: ['OFFCODE03'] },
      ],
      'write'
    );

    const app = appMod.createApp();
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    try {
      db?.close?.();
    } catch {
      // ignore close errors
    }
    if (tmpDir) {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      } catch {
        // ignore Windows temp lock
      }
    }
  });

  it('reports test mode on localhost and official mode on production host', async () => {
    const localH = await api('/api/health');
    const prodH = await api('/api/health', { prod: true });
    assert.equal(localH.status, 200);
    assert.equal(localH.data.code_mode, 'test');
    assert.equal(localH.data.db_mode, 'local-sqlite');
    assert.equal(prodH.data.code_mode, 'official');

    const localEl = await api('/api/election');
    const prodEl = await api('/api/election', { prod: true });
    assert.equal(localEl.data.is_test_mode, true);
    assert.equal(prodEl.data.is_test_mode, false);
    assert.equal(localEl.data.settings.status, 'not_started');
    assert.equal(localEl.data.candidates.length, 9);

    // Initial not_started state rejects verify & vote until committee opens Round 1
    const nsVerify = await api('/api/verify-code', {
      method: 'POST',
      body: { code: 'MVU1-DEMO1' },
    });
    const nsVote = await api('/api/vote', {
      method: 'POST',
      body: { code: 'MVU1-DEMO1', candidateId: localEl.data.candidates[0].id },
    });
    assert.equal(nsVerify.data.valid, false);
    assert.equal(nsVerify.data.reason, 'ELECTION_NOT_STARTED');
    assert.equal(nsVerify.data.round, null);
    assert.equal(nsVote.status, 403);
    assert.equal(nsVote.data.error, 'ELECTION_NOT_STARTED');

    // Open Round 1 for subsequent voting tests
    const openR1 = await api('/api/admin/settings', {
      method: 'PATCH',
      admin: true,
      body: { active_round: 1, status: 'open' },
    });
    assert.equal(openR1.status, 200);
    assert.equal(openR1.data.settings.status, 'open');
  });

  it('isolates localhost voting to test codes and never touches official_codes', async () => {
    // Official prod code must be rejected on localhost
    const prodOnLocal = await api('/api/verify-code', {
      method: 'POST',
      body: { code: 'OFFCODE01' },
    });
    assert.equal(prodOnLocal.data.valid, false);
    assert.equal(prodOnLocal.data.reason, 'CODE_INVALID');

    // Demo test code must pass on localhost
    const demoOnLocal = await api('/api/verify-code', {
      method: 'POST',
      body: { code: 'mvu1-demo1' },
    });
    assert.equal(demoOnLocal.data.valid, true);
    assert.equal(demoOnLocal.data.round, 1);

    const el = await api('/api/election');
    const cand1 = el.data.candidates[0];

    // Vote once -> 201; retry -> 409 CODE_ALREADY_USED
    const v1 = await api('/api/vote', {
      method: 'POST',
      body: { code: 'MVU1-DEMO1', candidateId: cand1.id },
    });
    assert.equal(v1.status, 201);
    assert.equal(v1.data.success, true);
    assert.match(v1.data.receipt_hash, /^MVU-[A-F0-9]{6}$/);

    const vDup = await api('/api/vote', {
      method: 'POST',
      body: { code: 'MVU1-DEMO1', candidateId: cand1.id },
    });
    assert.equal(vDup.status, 409);
    assert.equal(vDup.data.error, 'CODE_ALREADY_USED');

    // Confirm votes table preserves secret ballot (no voting code column stored)
    const voteCols = await db.execute('PRAGMA table_info(votes)');
    const colNames = voteCols.rows.map((r) => String(r.name));
    assert.equal(colNames.includes('code'), false);
    assert.equal(colNames.includes('voting_code'), false);

    // Localhost results count 15 test codes (1 used) and 1 test vote
    const localRes = await api('/api/results?round=1');
    assert.equal(localRes.data.total_codes, 15);
    assert.equal(localRes.data.used_codes, 1);
    assert.equal(localRes.data.total_votes, 1);

    // Production official_codes AND production votes must remain 100% untouched (0 used, 0 votes)
    const offRow = await db.execute(
      'SELECT (SELECT COUNT(*) FROM official_codes) AS total, (SELECT SUM(is_used) FROM official_codes) AS used, (SELECT COUNT(*) FROM votes) AS prod_votes, (SELECT COUNT(*) FROM test_votes) AS test_votes'
    );
    assert.equal(Number(offRow.rows[0].total), 3);
    assert.equal(Number(offRow.rows[0].used), 0);
    assert.equal(Number(offRow.rows[0].prod_votes), 0);
    assert.equal(Number(offRow.rows[0].test_votes), 1);

    // Prod /results must still see 0 votes even while localhost has 1 test vote
    const prodResWhileLocalVoted = await api('/api/results?round=1', { prod: true });
    assert.equal(prodResWhileLocalVoted.data.total_votes, 0);

    // Reset Round 1 on localhost resets test_votes + test codes only
    const resetRes = await api('/api/admin/reset-round', {
      method: 'POST',
      admin: true,
      body: { round: 1, confirm: 'RESET' },
    });
    assert.equal(resetRes.status, 200);
    assert.equal(resetRes.data.code_mode, 'test');

    const demoAgain = await api('/api/verify-code', {
      method: 'POST',
      body: { code: 'MVU1-DEMO1' },
    });
    assert.equal(demoAgain.data.valid, true);
  });

  it('uses official_codes exclusively on production host and blocks test codes', async () => {
    const demoOnProd = await api('/api/verify-code', {
      method: 'POST',
      prod: true,
      body: { code: 'MVU1-DEMO1' },
    });
    assert.equal(demoOnProd.data.valid, false);
    assert.equal(demoOnProd.data.reason, 'CODE_INVALID');

    const offOnProd = await api('/api/verify-code', {
      method: 'POST',
      prod: true,
      body: { code: 'OFFCODE01' },
    });
    assert.equal(offOnProd.data.valid, true);

    const el = await api('/api/election', { prod: true });
    const c1 = el.data.candidates[0];
    const c2 = el.data.candidates[1];

    const v1 = await api('/api/vote', {
      method: 'POST',
      prod: true,
      body: { code: 'OFFCODE01', candidateId: c1.id },
    });
    assert.equal(v1.status, 201);

    const vDup = await api('/api/vote', {
      method: 'POST',
      prod: true,
      body: { code: 'OFFCODE01', candidateId: c2.id },
    });
    assert.equal(vDup.status, 409);
    assert.equal(vDup.data.error, 'CODE_ALREADY_USED');

    const prodRes = await api('/api/results?round=1', { prod: true });
    assert.equal(prodRes.data.total_codes, 3);
    assert.equal(prodRes.data.used_codes, 1);
    assert.equal(prodRes.data.total_votes, 1);
    // Official >0 vote rule: only 1 candidate has votes -> only 1 qualified (not 9 or 11)
    assert.equal(prodRes.data.candidates.filter((c) => c.qualified).length, 1);

    // Localhost /results must NOT see prod votes, and localhost reset must NOT wipe prod votes
    const localResDuringProd = await api('/api/results?round=1');
    assert.equal(localResDuringProd.data.total_votes, 0);
    await api('/api/admin/reset-round', {
      method: 'POST',
      admin: true,
      body: { round: 1, confirm: 'RESET' },
    });
    const prodStillIntact = await api('/api/results?round=1', { prod: true });
    assert.equal(prodStillIntact.data.total_votes, 1);
    assert.equal(prodStillIntact.data.used_codes, 1);

    // Clean reset on prod host for subsequent tests
    await api('/api/admin/reset-round', {
      method: 'POST',
      prod: true,
      admin: true,
      body: { round: 1, confirm: 'RESET' },
    });
  });

  it('enforces not_started, waiting, and closed election status gates', async () => {
    const el = await api('/api/election');
    const candId = el.data.candidates[0].id;

    // Not Started (initial pre-election state)
    const nsSet = await api('/api/admin/settings', {
      method: 'PATCH',
      admin: true,
      body: { active_round: 1, status: 'not_started' },
    });
    assert.equal(nsSet.status, 200);
    assert.equal(nsSet.data.settings.status, 'not_started');
    const nsVerify = await api('/api/verify-code', { method: 'POST', body: { code: 'MVU1-DEMO1' } });
    const nsVote = await api('/api/vote', { method: 'POST', body: { code: 'MVU1-DEMO1', candidateId: candId } });
    assert.equal(nsVerify.data.reason, 'ELECTION_NOT_STARTED');
    assert.equal(nsVote.status, 403);
    assert.equal(nsVote.data.error, 'ELECTION_NOT_STARTED');

    // Waiting
    await api('/api/admin/settings', { method: 'PATCH', admin: true, body: { status: 'waiting' } });
    const wVerify = await api('/api/verify-code', { method: 'POST', body: { code: 'MVU1-DEMO1' } });
    const wVote = await api('/api/vote', { method: 'POST', body: { code: 'MVU1-DEMO1', candidateId: candId } });
    assert.equal(wVerify.data.reason, 'ELECTION_WAITING');
    assert.equal(wVote.status, 403);
    assert.equal(wVote.data.error, 'ELECTION_WAITING');

    // Closed
    await api('/api/admin/settings', { method: 'PATCH', admin: true, body: { status: 'closed' } });
    const cVerify = await api('/api/verify-code', { method: 'POST', body: { code: 'MVU1-DEMO1' } });
    const cVote = await api('/api/vote', { method: 'POST', body: { code: 'MVU1-DEMO1', candidateId: candId } });
    assert.equal(cVerify.data.reason, 'ELECTION_CLOSED');
    assert.equal(cVote.status, 403);
    assert.equal(cVote.data.error, 'ELECTION_CLOSED');

    // Restore open
    await api('/api/admin/settings', { method: 'PATCH', admin: true, body: { status: 'open' } });
  });

  it('runs full 2-round flow: R1 cutoff tie detection, ROUND2 candidate codes, 3-role ballot, self-vote block, and separate leadership tallies', async () => {
    const el = await api('/api/election');
    const [c1, c2, c3, c4, c5] = el.data.candidates;

    // Set seats_count = 2 temporarily to test cutoff tie detection (#2 and #3 tied at 1 vote each)
    await api('/api/admin/settings', { method: 'PATCH', admin: true, body: { seats_count: 2 } });

    await api('/api/vote', { method: 'POST', body: { code: 'MVU1-DEMO1', candidateId: c1.id } });
    await api('/api/vote', { method: 'POST', body: { code: 'MVU1-DEMO2', candidateId: c1.id } });
    await api('/api/vote', { method: 'POST', body: { code: 'MVU1-DEMO3', candidateId: c2.id } });
    await api('/api/vote', { method: 'POST', body: { code: 'MVU1-DEMO4', candidateId: c3.id } });

    const r1Tied = await api('/api/results?round=1');
    assert.equal(r1Tied.data.ties.round1_cutoff, true);

    // Break tie in favor of c2
    await api('/api/vote', { method: 'POST', body: { code: 'MVU1-DEMO5', candidateId: c2.id } });
    const r1Clean = await api('/api/results?round=1');
    assert.equal(r1Clean.data.ties.round1_cutoff, false);
    assert.equal(r1Clean.data.candidates.filter((c) => c.qualified).length, 2);

    // Promote 4 candidates (c1..c4) to Round 2 on production host -> generates official ROUND2-XXXXX codes
    const advProd = await api('/api/admin/advance-round-2', {
      method: 'POST',
      prod: true,
      admin: true,
      body: {
        candidate_ids: [c1.id, c2.id, c3.id, c4.id],
        generate_codes: true,
        open_immediately: true,
      },
    });
    assert.equal(advProd.status, 200);
    assert.equal(advProd.data.promoted_count, 4);
    assert.equal(advProd.data.generated_codes.length, 4);
    assert.ok(advProd.data.generated_codes.every((item) => item.code.startsWith('ROUND2-')));

    // Localhost test Round 2 codes (ROUND2-TEST1..9) must be blocked on production host,
    // and production ROUND2 codes must be blocked on localhost
    const prodRejectsTestR2 = await api('/api/verify-code', {
      method: 'POST',
      prod: true,
      body: { code: 'ROUND2-TEST1' },
    });
    assert.equal(prodRejectsTestR2.data.valid, false);
    assert.equal(prodRejectsTestR2.data.reason, 'CODE_INVALID');

    const localRejectsProdR2 = await api('/api/verify-code', {
      method: 'POST',
      body: { code: advProd.data.generated_codes[0].code },
    });
    assert.equal(localRejectsProdR2.data.valid, false);
    assert.equal(localRejectsProdR2.data.reason, 'CODE_INVALID');

    // Re-running sync-round-2 on localhost or prod should not duplicate existing candidate codes
    const syncAgain = await api('/api/admin/codes/sync-round-2', { method: 'POST', admin: true });
    assert.equal(syncAgain.status, 201);
    assert.equal(syncAgain.data.count, 0);

    // Admin localhost Round 2 code list includes ROUND2-TEST1..9 tied to candidates
    const r2List = await api('/api/admin/codes?round=2', { admin: true });
    const codeForC1 = r2List.data.codes.find((c) => c.candidate_id === c1.id);
    const codeForC2 = r2List.data.codes.find((c) => c.candidate_id === c2.id);
    const codeForC3 = r2List.data.codes.find((c) => c.candidate_id === c3.id);
    assert.ok(codeForC1 && codeForC2 && codeForC3);
    assert.equal(codeForC1.code, 'ROUND2-TEST1');
    assert.equal(codeForC1.attendee_name, c1.name_km);
    assert.equal(codeForC1.attendee_search_alias, c1.name_en);

    // Verifying Round 2 code returns candidate welcome profile & voter_candidate_id
    const vC1 = await api('/api/verify-code', { method: 'POST', body: { code: codeForC1.code } });
    assert.equal(vC1.data.valid, true);
    assert.equal(vC1.data.round, 2);
    assert.equal(vC1.data.voter_name, c1.name_km);
    assert.equal(vC1.data.voter_alias, c1.name_en);
    assert.equal(vC1.data.voter_candidate_id, c1.id);

    // Round 1 code must be rejected during Round 2 with CODE_WRONG_ROUND
    const r1CodeInR2 = await api('/api/verify-code', {
      method: 'POST',
      body: { code: 'MVU1-A7K2' },
    });
    assert.equal(r1CodeInR2.data.valid, false);
    assert.equal(r1CodeInR2.data.reason, 'CODE_WRONG_ROUND');
    assert.equal(r1CodeInR2.data.code_round, 1);
    assert.equal(r1CodeInR2.data.active_round, 2);

    // Validation guards: missing selections, duplicate candidate, ineligible candidate, and self-vote
    const missingSel = await api('/api/vote', {
      method: 'POST',
      body: { code: codeForC1.code, selections: { president: c2.id, vice_president: c3.id } },
    });
    assert.equal(missingSel.status, 400);
    assert.equal(missingSel.data.error, 'SELECTIONS_REQUIRED');

    const dupSel = await api('/api/vote', {
      method: 'POST',
      body: {
        code: codeForC1.code,
        selections: { president: c2.id, vice_president: c2.id, secretary_general: c3.id },
      },
    });
    assert.equal(dupSel.status, 400);
    assert.equal(dupSel.data.error, 'DUPLICATE_CANDIDATE_SELECTION');

    const badCand = await api('/api/vote', {
      method: 'POST',
      body: {
        code: codeForC1.code,
        selections: { president: c2.id, vice_president: c3.id, secretary_general: c5.id },
      },
    });
    assert.equal(badCand.status, 400);
    assert.equal(badCand.data.error, 'CANDIDATE_NOT_ELIGIBLE');

    const selfVote = await api('/api/vote', {
      method: 'POST',
      body: {
        code: codeForC1.code,
        selections: { president: c1.id, vice_president: c2.id, secretary_general: c3.id },
      },
    });
    assert.equal(selfVote.status, 400);
    assert.equal(selfVote.data.error, 'CANNOT_VOTE_FOR_SELF');

    // Cast 3 valid Round 2 ballots (none voting for themselves)
    const vote1 = await api('/api/vote', {
      method: 'POST',
      body: {
        code: codeForC1.code,
        selections: { president: c2.id, vice_president: c3.id, secretary_general: c4.id },
      },
    });
    assert.equal(vote1.status, 201);
    assert.equal(vote1.data.selections.president.id, c2.id);
    assert.equal(vote1.data.selections.vice_president.id, c3.id);
    assert.equal(vote1.data.selections.secretary_general.id, c4.id);

    const vote2 = await api('/api/vote', {
      method: 'POST',
      body: {
        code: codeForC2.code,
        selections: { president: c1.id, vice_president: c3.id, secretary_general: c4.id },
      },
    });
    assert.equal(vote2.status, 201);

    const vote3 = await api('/api/vote', {
      method: 'POST',
      body: {
        code: codeForC3.code,
        selections: { president: c2.id, vice_president: c1.id, secretary_general: c4.id },
      },
    });
    assert.equal(vote3.status, 201);

    const r2Res = await api('/api/results?round=2');
    assert.equal(r2Res.data.total_votes, 3); // 3 ballots cast
    assert.equal(r2Res.data.positions.president.winner.id, c2.id); // 2 votes for c2
    assert.equal(r2Res.data.positions.president.winner.votes, 2);
    assert.equal(r2Res.data.positions.vice_president.winner.id, c3.id); // 2 votes for c3
    assert.equal(r2Res.data.positions.vice_president.winner.votes, 2);
    assert.equal(r2Res.data.positions.secretary_general.winner.id, c4.id); // 3 votes for c4
    assert.equal(r2Res.data.positions.secretary_general.winner.votes, 3);

    // Voiding a Round 2 code via Make Available removes all 3 of its role votes atomically
    const undoR2 = await api(`/api/admin/codes/${codeForC3.id}`, {
      method: 'PATCH',
      admin: true,
      body: { round: 2, is_used: false },
    });
    assert.equal(undoR2.status, 200);
    assert.equal(undoR2.data.voided_votes, 3);

    const r2AfterUndo = await api('/api/results?round=2');
    assert.equal(r2AfterUndo.data.total_votes, 2);
    assert.equal(r2AfterUndo.data.ties.round2_president, true); // c1=1, c2=1
    assert.equal(r2AfterUndo.data.positions.secretary_general.winner.votes, 2);
  });

  it('protects admin routes with passcode and supports candidate & code CRUD', async () => {
    const unauth = await api('/api/admin/overview');
    assert.equal(unauth.status, 401);

    const badPass = await api('/api/admin/verify', {
      method: 'POST',
      body: { passcode: 'wrong-pass' },
    });
    assert.equal(badPass.status, 401);

    // Create candidate #99, reject duplicate #99, update, delete
    const created = await api('/api/admin/candidates', {
      method: 'POST',
      admin: true,
      body: { ballot_number: 99, name_km: 'សាកល្បង', name_en: 'Test Candidate' },
    });
    assert.equal(created.status, 201);

    const dup = await api('/api/admin/candidates', {
      method: 'POST',
      admin: true,
      body: { ballot_number: 99, name_km: 'ស្ទួន', name_en: 'Dup' },
    });
    assert.equal(dup.status, 409);
    assert.equal(dup.data.error, 'BALLOT_NUMBER_EXISTS');

    const upd = await api(`/api/admin/candidates/${created.data.id}`, {
      method: 'PUT',
      admin: true,
      body: { name_en: 'Updated Candidate' },
    });
    assert.equal(upd.status, 200);

    const del = await api(`/api/admin/candidates/${created.data.id}`, {
      method: 'DELETE',
      admin: true,
    });
    assert.equal(del.status, 200);

    // Reset guard requires exact 'RESET' confirmation string
    const badReset = await api('/api/admin/reset-round', {
      method: 'POST',
      admin: true,
      body: { round: 1, confirm: 'NOPE' },
    });
    assert.equal(badReset.status, 400);
    assert.equal(badReset.data.error, 'CONFIRMATION_REQUIRED');
  });

  it('supports manual Round 2 candidate selection, round open/close, and code revoke/re-enable', async () => {
    // Reset to clean Round 1 open first
    await api('/api/admin/reset-round', { method: 'POST', admin: true, body: { round: 1, confirm: 'RESET' } });
    await api('/api/admin/reset-round', { method: 'POST', admin: true, body: { round: 2, confirm: 'RESET' } });
    await api('/api/admin/settings', { method: 'PATCH', admin: true, body: { active_round: 1, status: 'open' } });

    // Revoke a localhost test code -> verify rejects as used -> re-enable -> valid again (official_codes untouched)
    const localCodes = await api('/api/admin/codes?round=1', { admin: true });
    const targetLocal = localCodes.data.codes.find((c) => c.code === 'MVU1-DEMO2');
    assert.ok(targetLocal);

    const revLocal = await api(`/api/admin/codes/${targetLocal.id}`, {
      method: 'PATCH',
      admin: true,
      body: { round: 1, is_used: true },
    });
    assert.equal(revLocal.status, 200);
    assert.equal(revLocal.data.is_used, true);

    const checkRevoked = await api('/api/verify-code', {
      method: 'POST',
      body: { code: 'MVU1-DEMO2' },
    });
    assert.equal(checkRevoked.data.valid, false);
    assert.equal(checkRevoked.data.reason, 'CODE_ALREADY_USED');

    // Confirm prod official_codes stayed untouched while localhost revoked test code
    const prodStillClean = await api('/api/results?round=1', { prod: true });
    assert.equal(prodStillClean.data.used_codes, 0);

    const restoreLocal = await api(`/api/admin/codes/${targetLocal.id}`, {
      method: 'PATCH',
      admin: true,
      body: { round: 1, is_used: false },
    });
    assert.equal(restoreLocal.status, 200);
    const checkRestored = await api('/api/verify-code', {
      method: 'POST',
      body: { code: 'MVU1-DEMO2' },
    });
    assert.equal(checkRestored.data.valid, true);

    // Same revoke/make-available test on prod host (official_codes)
    const prodCodes = await api('/api/admin/codes?round=1', { prod: true, admin: true });
    const targetProd = prodCodes.data.codes.find((c) => c.code === 'OFFCODE02');
    assert.ok(targetProd);

    await api(`/api/admin/codes/${targetProd.id}`, {
      method: 'PATCH',
      prod: true,
      admin: true,
      body: { round: 1, is_used: true },
    });
    const prodRevCheck = await api('/api/verify-code', {
      method: 'POST',
      prod: true,
      body: { code: 'OFFCODE02' },
    });
    assert.equal(prodRevCheck.data.reason, 'CODE_ALREADY_USED');

    await api(`/api/admin/codes/${targetProd.id}`, {
      method: 'PATCH',
      prod: true,
      admin: true,
      body: { round: 1, is_used: false },
    });
    const prodRestoreCheck = await api('/api/verify-code', {
      method: 'POST',
      prod: true,
      body: { code: 'OFFCODE02' },
    });
    assert.equal(prodRestoreCheck.data.valid, true);

    // Close Round 1 -> Commence Round 2 with explicit candidate_ids -> Open Round 2 -> Close Round 2
    const closeR1 = await api('/api/admin/settings', {
      method: 'PATCH',
      admin: true,
      body: { active_round: 1, status: 'closed' },
    });
    assert.equal(closeR1.data.settings.status, 'closed');

    const ov = await api('/api/admin/overview', { admin: true });
    const picked = [ov.data.candidates[2].id, ov.data.candidates[4].id, ov.data.candidates[6].id];

    const manualAdv = await api('/api/admin/advance-round-2', {
      method: 'POST',
      admin: true,
      body: { candidate_ids: picked, generate_codes: true, open_immediately: true },
    });
    assert.equal(manualAdv.status, 200);
    assert.equal(manualAdv.data.promoted_count, 3);
    assert.equal(manualAdv.data.status, 'open');

    const r2Ballot = await api('/api/election');
    assert.equal(r2Ballot.data.settings.active_round, 2);
    assert.equal(r2Ballot.data.settings.status, 'open');
    assert.deepEqual(
      r2Ballot.data.candidates.map((c) => c.id).sort((a, b) => a - b),
      [...picked].sort((a, b) => a - b)
    );

    const closeR2 = await api('/api/admin/settings', {
      method: 'PATCH',
      admin: true,
      body: { active_round: 2, status: 'closed' },
    });
    assert.equal(closeR2.data.settings.active_round, 2);
    assert.equal(closeR2.data.settings.status, 'closed');
  });

  it('shows attendee assignments only in the authenticated official code list', async () => {
    await db.execute({
      sql: `INSERT INTO official_code_attendees (code_id, attendee_number, attendee_name, search_alias, organization)
            SELECT id, ?, ?, ?, ? FROM official_codes WHERE code = ?`,
      args: [8, 'សយ ពិសិដ្ឋ', 'Soy Piseth', 'MVU', 'OFFCODE01'],
    });

    const unauthorized = await api('/api/admin/codes?round=1', { prod: true });
    assert.equal(unauthorized.status, 401);

    const official = await api('/api/admin/codes?round=1', { prod: true, admin: true });
    const assigned = official.data.codes.find((code) => code.code === 'OFFCODE01');
    const unassigned = official.data.codes.find((code) => code.code === 'OFFCODE02');
    assert.equal(assigned.attendee_name, 'សយ ពិសិដ្ឋ');
    assert.equal(assigned.attendee_number, 8);
    assert.equal(assigned.attendee_search_alias, 'Soy Piseth');
    assert.equal(assigned.organization, 'MVU');
    assert.equal(unassigned.attendee_name, null);
    assert.equal(unassigned.attendee_number, null);

    const local = await api('/api/admin/codes?round=1', { admin: true });
    assert.ok(local.data.codes.every((code) => !code.attendee_name));

    // When Round 1 is open, verifying an assigned official code greets the participant by name
    await api('/api/admin/settings', {
      method: 'PATCH',
      prod: true,
      admin: true,
      body: { active_round: 1, status: 'open' },
    });
    await api(`/api/admin/codes/${assigned.id}`, {
      method: 'PATCH',
      prod: true,
      admin: true,
      body: { round: 1, is_used: false },
    });
    const verifyAssigned = await api('/api/verify-code', {
      method: 'POST',
      prod: true,
      body: { code: 'OFFCODE01' },
    });
    assert.equal(verifyAssigned.data.valid, true);
    assert.equal(verifyAssigned.data.voter_name, 'សយ ពិសិដ្ឋ');
    assert.equal(verifyAssigned.data.voter_alias, 'Soy Piseth');

    const verifyUnassigned = await api('/api/verify-code', {
      method: 'POST',
      prod: true,
      body: { code: 'OFFCODE02' },
    });
    assert.equal(verifyUnassigned.data.valid, true);
    assert.equal(verifyUnassigned.data.voter_name, null);
  });

  it('adds a participant and assigns one new official code', async () => {
    const route = '/api/admin/participants';
    const participant = { name: 'អ្នកចូលរួម', search_alias: 'Test Attendee', organization: 'MVU' };
    const request = { method: 'POST', body: participant };
    const unauthorized = await api(route, { ...request, prod: true });
    assert.equal(unauthorized.status, 401);
    const local = await api(route, { ...request, admin: true });
    assert.equal(local.status, 400);
    const invalid = await api(route, { ...request, prod: true, admin: true, body: { ...participant, organization: 'invalid' } });
    assert.equal(invalid.status, 400);

    const result = await api(route, { ...request, prod: true, admin: true });
    assert.equal(result.status, 201);
    assert.match(result.data.code, /^[A-HJ-NP-Z2-9]{9}$/);
    assert.equal(result.data.attendee_number, 9);
    const list = await api('/api/admin/codes?round=1', { prod: true, admin: true });
    const assigned = list.data.codes.find((item) => item.code === result.data.code);
    assert.equal(list.data.codes.length, 4);
    assert.equal(assigned.attendee_name, participant.name);
    assert.equal(assigned.attendee_search_alias, participant.search_alias);
    assert.equal(assigned.organization, participant.organization);
    assert.equal(assigned.is_used, false);
  });

  it('requires a batch name and deletes only an entirely unused selection', async () => {
    const admin = { method: 'POST', prod: true, admin: true };
    const generate = '/api/admin/codes/generate';
    const remove = '/api/admin/codes/delete-batch';
    const unnamed = await api(generate, { ...admin, body: { round: 1, count: 2, label: '  ' } });
    assert.equal(unnamed.status, 400);
    assert.equal(unnamed.data.error, 'INVALID_BATCH_NAME');
    const named = await api(generate, { ...admin, body: { round: 1, count: 3, label: ' Guest Ticket ' } });
    assert.equal(named.status, 201);
    assert.equal(named.data.count, 3);
    const list = () => api('/api/admin/codes?round=1', { prod: true, admin: true });
    const batch = (await list()).data.codes.filter((row) => named.data.codes.includes(row.code));
    assert.equal(batch.length, 3);
    assert.ok(batch.every((row) => row.label === 'Guest Ticket'));
    await db.execute({ sql: 'UPDATE official_codes SET is_used = 1 WHERE id = ?', args: [batch[2].id] });

    const mixed = await api(remove, { ...admin, body: { round: 1, ids: batch.map((row) => row.id) } });
    assert.equal(mixed.status, 409);
    assert.equal((await list()).data.codes.filter((row) => named.data.codes.includes(row.code)).length, 3);

    const unused = await api(remove, { ...admin, body: { round: 1, ids: batch.slice(0, 2).map((row) => row.id) } });
    assert.equal(unused.status, 200);
    assert.equal(unused.data.count, 2);
    const remaining = (await list()).data.codes.filter((row) => named.data.codes.includes(row.code));
    assert.equal(remaining.length, 1);
    assert.equal(remaining[0].id, batch[2].id);
  });

  it('voids a stolen-code vote when admin marks the code available again', async () => {
    await api('/api/admin/reset-round', {
      method: 'POST',
      prod: true,
      admin: true,
      body: { round: 1, confirm: 'RESET' },
    });
    await api('/api/admin/settings', {
      method: 'PATCH',
      prod: true,
      admin: true,
      body: { active_round: 1, status: 'open' },
    });

    const ballot = await api('/api/election', { prod: true });
    const candA = ballot.data.candidates[0].id;
    const candB = ballot.data.candidates[1].id;
    const candC = ballot.data.candidates[2].id;

    // Legitimate voter 1 casts a vote with OFFCODE01 (must remain untouched)
    const legitVote = await api('/api/vote', {
      method: 'POST',
      prod: true,
      body: { code: 'OFFCODE01', candidateId: candC },
    });
    assert.equal(legitVote.status, 201);

    // Thief uses stolen OFFCODE02 to vote for candA
    const stolenVote = await api('/api/vote', {
      method: 'POST',
      prod: true,
      body: { code: 'OFFCODE02', candidateId: candA },
    });
    assert.equal(stolenVote.status, 201);

    // Rightful owner of OFFCODE02 gets blocked
    const blockedOwner = await api('/api/vote', {
      method: 'POST',
      prod: true,
      body: { code: 'OFFCODE02', candidateId: candB },
    });
    assert.equal(blockedOwner.status, 409);
    assert.equal(blockedOwner.data.error, 'CODE_ALREADY_USED');

    const beforeUndo = await api('/api/results?round=1', { prod: true });
    assert.equal(beforeUndo.data.total_votes, 2);
    assert.equal(beforeUndo.data.candidates.find((c) => c.id === candA).votes, 1);
    assert.equal(beforeUndo.data.candidates.find((c) => c.id === candC).votes, 1);

    // Raw DB stores only HMAC code_tag (never plaintext code)
    const rawVoteRows = await db.execute('SELECT code_tag FROM votes WHERE round = 1');
    assert.equal(rawVoteRows.rows.length, 2);
    assert.ok(rawVoteRows.rows.every((r) => /^[0-9a-f]{64}$/.test(String(r.code_tag))));

    // Admin clicks "Make Available" on OFFCODE02 -> voids thief's vote atomically
    const codesList = await api('/api/admin/codes?round=1', { prod: true, admin: true });
    const stolenRow = codesList.data.codes.find((c) => c.code === 'OFFCODE02');
    const restoreRes = await api(`/api/admin/codes/${stolenRow.id}`, {
      method: 'PATCH',
      prod: true,
      admin: true,
      body: { round: 1, is_used: false },
    });
    assert.equal(restoreRes.status, 200);
    assert.equal(restoreRes.data.voided_votes, 1);

    const afterUndo = await api('/api/results?round=1', { prod: true });
    assert.equal(afterUndo.data.total_votes, 1);
    assert.equal(afterUndo.data.candidates.find((c) => c.id === candA).votes, 0);
    assert.equal(afterUndo.data.candidates.find((c) => c.id === candC).votes, 1);

    // Rightful owner now casts their real vote for candB
    const ownerVote = await api('/api/vote', {
      method: 'POST',
      prod: true,
      body: { code: 'OFFCODE02', candidateId: candB },
    });
    assert.equal(ownerVote.status, 201);

    const finalResults = await api('/api/results?round=1', { prod: true });
    assert.equal(finalResults.data.total_votes, 2);
    assert.equal(finalResults.data.candidates.find((c) => c.id === candA).votes, 0);
    assert.equal(finalResults.data.candidates.find((c) => c.id === candB).votes, 1);
    assert.equal(finalResults.data.candidates.find((c) => c.id === candC).votes, 1);
  });

  it('serves API cleanly via Vercel api/index.js serverless handler', async () => {
    const http = await import('node:http');
    const { default: handler } = await import('../api/index.js');
    const vercelSrv = http.createServer((req, res) => handler(req, res));
    await new Promise((resolve) => vercelSrv.listen(0, '127.0.0.1', resolve));
    try {
      const { port } = vercelSrv.address();
      const r = await fetch(`http://127.0.0.1:${port}/api/health`, {
        headers: { 'x-forwarded-host': 'mvu-election-website.vercel.app' },
      });
      const body = await r.json();
      assert.equal(r.status, 200);
      assert.equal(body.ok, true);
      assert.equal(body.code_mode, 'official');
    } finally {
      await new Promise((resolve) => vercelSrv.close(resolve));
    }
  });
});
