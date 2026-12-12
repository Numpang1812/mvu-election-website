import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Shield,
  Sliders,
  Users,
  KeyRound,
  BarChart3,
  Plus,
  Trash2,
  Pencil,
  Copy,
  Check,
  Download,
  Printer,
  ArrowRightCircle,
  ExternalLink,
  RefreshCw,
  LogOut,
  AlertTriangle,
  Database,
  Upload,
  Loader2,
  X,
  Crown,
  Play,
  Lock,
  Clock,
  CalendarClock,
  Ban,
  RotateCcw,
  Search,
  ArrowUpDown,
} from 'lucide-react';
import { verifyAdminPasscode, adminRequest } from '../api/client';
import { useLang } from '../context/LanguageContext';
import CandidateAvatar from '../components/CandidateAvatar';
import HeaderLogos from '../components/HeaderLogos';
import { buildCodesCsvRows, getCodeDisplayName, serializeCsv } from '../utils/codeExport';

// Client-side square crop + JPEG compress (320x320) so photos persist directly inside Turso DB
function compressImageFile(file, size = 320, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = Math.max(0, (img.height - minSide) / 4); // slightly top-weighted for portraits
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = reject;
      img.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function downloadCsv(filename, rows) {
  const blob = new Blob([serializeCsv(rows)], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const EMPTY_FORM = {
  ballot_number: '',
  name_km: '',
  name_en: '',
  generation_km: '',
  generation_en: '',
  role_km: '',
  role_en: '',
  bio_km: '',
  bio_en: '',
  photo_url: '',
  in_round_1: true,
  in_round_2: true,
};

function normalizeCodeSearch(value) {
  return value.normalize('NFKC').toLowerCase().replace(/[\s\u200b\u200c\u200d]+/gu, '');
}

export default function AdminPage() {
  const { lang, setLang, t, num } = useLang();
  const a = t.admin;
  const adminTextRef = useRef(a);
  adminTextRef.current = a;

  const [passcode, setPasscode] = useState(() => sessionStorage.getItem('mvuac_admin_pass') || '');
  const [passInput, setPassInput] = useState('');
  const [authed, setAuthed] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  const [tab, setTab] = useState('control'); // control | candidates | codes | tally
  const [overview, setOverview] = useState(null);
  const [codes, setCodes] = useState([]);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState(null);

  // Settings form state
  const [settingsForm, setSettingsForm] = useState(null);
  const [savingSettings, setSavingSettings] = useState(false);

  // Candidate modal & sort state
  const [candModalOpen, setCandModalOpen] = useState(false);
  const [editingCand, setEditingCand] = useState(null);
  const [candForm, setCandForm] = useState(EMPTY_FORM);
  const [savingCand, setSavingCand] = useState(false);
  const [candSortByVotes, setCandSortByVotes] = useState(false);

  // Round 2 manual selection & commencement state
  const [selectedR2Ids, setSelectedR2Ids] = useState([]);
  const r2SelectionTouchedRef = useRef(false);
  const [r2GenerateCodes, setR2GenerateCodes] = useState(true);
  const [r2OpenImmediately, setR2OpenImmediately] = useState(false);
  const [advancingR2, setAdvancingR2] = useState(false);

  // Code generator & status state
  const [codeRoundTab, setCodeRoundTab] = useState(1);
  const [codeFilter, setCodeFilter] = useState('all'); // all | unused | used
  const [codeSearch, setCodeSearch] = useState('');
  const [codeBatch, setCodeBatch] = useState('');
  const [selectedCodeKeys, setSelectedCodeKeys] = useState(() => new Set());
  const [deletingCodes, setDeletingCodes] = useState(false);
  const [togglingCodeKey, setTogglingCodeKey] = useState(null);
  const [genCount, setGenCount] = useState(20);
  const [genPrefix, setGenPrefix] = useState('');
  const [genLabel, setGenLabel] = useState('');
  const [generating, setGenerating] = useState(false);
  const [participant, setParticipant] = useState({ name: '', search_alias: '', organization: 'Unlisted' });
  const [addingParticipant, setAddingParticipant] = useState(false);
  const [lastAddedParticipant, setLastAddedParticipant] = useState(null);
  const [copiedId, setCopiedId] = useState(null);

  // Reset modal state
  const [resetRoundTarget, setResetRoundTarget] = useState(null);
  const [resetConfirmText, setResetConfirmText] = useState('');

  const showToast = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast((cur) => (cur?.msg === msg ? null : cur)), 3800);
  };

  const fetchAll = useCallback(
    async (pass = passcode) => {
      if (!pass) return;
      setLoading(true);
      try {
        const [ov, cd] = await Promise.all([
          adminRequest('/overview', pass),
          adminRequest('/codes', pass),
        ]);
        setOverview(ov);
        setSettingsForm(ov.settings);
        setCodes(cd.codes || []);
        if (!r2SelectionTouchedRef.current) {
          const existingR2 = (ov.candidates || []).filter((c) => c.in_round_2).map((c) => c.id);
          if (existingR2.length > 0) {
            setSelectedR2Ids(existingR2);
          } else {
            const qualifiedR1 = (ov.round1?.candidates || [])
              .filter((c) => c.qualified)
              .map((c) => c.id);
            setSelectedR2Ids(qualifiedR1);
          }
        }
      } catch (err) {
        if (err.status === 401) {
          sessionStorage.removeItem('mvuac_admin_pass');
          setAuthed(false);
          setPasscode('');
        } else {
          showToast(adminTextRef.current.toastLoadFail, 'error');
        }
      } finally {
        setLoading(false);
      }
    },
    [passcode]
  );

  // Auto-verify stored session passcode
  useEffect(() => {
    if (!passcode || authed) return;
    verifyAdminPasscode(passcode)
      .then(() => {
        setAuthed(true);
        fetchAll(passcode);
      })
      .catch(() => {
        sessionStorage.removeItem('mvuac_admin_pass');
        setPasscode('');
      });
  }, [passcode, authed, fetchAll]);

  const handleUnlock = async (e) => {
    e.preventDefault();
    setAuthError('');
    setAuthLoading(true);
    try {
      await verifyAdminPasscode(passInput);
      sessionStorage.setItem('mvuac_admin_pass', passInput);
      setPasscode(passInput);
      setAuthed(true);
      await fetchAll(passInput);
    } catch {
      setAuthError(a.invalidPasscode);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = () => {
    sessionStorage.removeItem('mvuac_admin_pass');
    setAuthed(false);
    setPasscode('');
    setPassInput('');
    setOverview(null);
  };

  const updateSettingsQuick = async (patch) => {
    setSavingSettings(true);
    try {
      await adminRequest('/settings', passcode, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      await fetchAll();
      showToast(a.toastSettingsSaved);
    } catch {
      showToast(a.toastSettingsFail, 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  const toggleSelectR2 = (id) => {
    r2SelectionTouchedRef.current = true;
    setSelectedR2Ids((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const selectTopVotedR2 = () => {
    r2SelectionTouchedRef.current = true;
    const qualified = (overview?.round1?.candidates || [])
      .filter((c) => c.qualified)
      .map((c) => c.id);
    setSelectedR2Ids(qualified);
  };

  const selectAllR2 = () => {
    r2SelectionTouchedRef.current = true;
    setSelectedR2Ids((overview?.round1?.candidates || []).map((c) => c.id));
  };

  const clearR2Selection = () => {
    r2SelectionTouchedRef.current = true;
    setSelectedR2Ids([]);
  };

  const handleAdvanceRound2 = async () => {
    if (selectedR2Ids.length === 0) {
      showToast(a.toastNoSelectedR2, 'error');
      return;
    }
    const msg = `${a.commenceR2ConfirmPrefix} ${num(selectedR2Ids.length)} ${a.commenceR2ConfirmSuffix}`;
    if (!window.confirm(msg)) return;

    setAdvancingR2(true);
    try {
      const res = await adminRequest('/advance-round-2', passcode, {
        method: 'POST',
        body: JSON.stringify({
          candidate_ids: selectedR2Ids,
          generate_codes: r2GenerateCodes,
          open_immediately: r2OpenImmediately,
        }),
      });
      r2SelectionTouchedRef.current = false;
      await fetchAll();
      setCodeRoundTab(2);
      setCodeBatch('');
      setSelectedCodeKeys(new Set());
      setGenPrefix('ROUND2');
      showToast(`${a.toastPromotedPrefix} ${num(res.promoted_count)} ${a.toastPromotedSuffix}`);
    } catch (err) {
      showToast(
        err.code === 'NO_CANDIDATES_SELECTED'
          ? a.toastNoSelectedR2
          : err.code === 'NO_ROUND1_WINNERS'
          ? a.toastNoR1Winners
          : a.toastAdvanceFail,
        'error'
      );
    } finally {
      setAdvancingR2(false);
    }
  };

  // Candidate Modal handlers
  const openAddCandidate = () => {
    const nextNum =
      overview?.candidates?.length > 0
        ? Math.max(...overview.candidates.map((c) => c.ballot_number)) + 1
        : 1;
    setEditingCand(null);
    setCandForm({ ...EMPTY_FORM, ballot_number: nextNum });
    setCandModalOpen(true);
  };

  const openEditCandidate = (cand) => {
    setEditingCand(cand);
    setCandForm({
      ballot_number: cand.ballot_number,
      name_km: cand.name_km,
      name_en: cand.name_en,
      generation_km: cand.generation_km,
      generation_en: cand.generation_en,
      role_km: cand.role_km,
      role_en: cand.role_en,
      bio_km: cand.bio_km,
      bio_en: cand.bio_en,
      photo_url: cand.photo_url,
      in_round_1: cand.in_round_1,
      in_round_2: cand.in_round_2,
    });
    setCandModalOpen(true);
  };

  const handlePhotoFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file);
      setCandForm((f) => ({ ...f, photo_url: dataUrl }));
    } catch {
      showToast(a.toastPhotoFail, 'error');
    }
  };

  const handleSaveCandidate = async (e) => {
    e.preventDefault();
    setSavingCand(true);
    try {
      if (editingCand) {
        await adminRequest(`/candidates/${editingCand.id}`, passcode, {
          method: 'PUT',
          body: JSON.stringify(candForm),
        });
      } else {
        await adminRequest('/candidates', passcode, {
          method: 'POST',
          body: JSON.stringify(candForm),
        });
      }
      setCandModalOpen(false);
      await fetchAll();
      showToast(editingCand ? a.toastCandUpdated : a.toastCandAdded);
    } catch (err) {
      showToast(
        err.code === 'BALLOT_NUMBER_EXISTS' ? a.toastBallotExists : a.toastCandSaveFail,
        'error'
      );
    } finally {
      setSavingCand(false);
    }
  };

  const handleDeleteCandidate = async (cand) => {
    const candLabel = lang === 'km' ? cand.name_km : cand.name_en;
    if (!window.confirm(`${a.confirmDeleteCand} ${num(cand.ballot_number)} ${candLabel}?`)) return;
    try {
      await adminRequest(`/candidates/${cand.id}`, passcode, { method: 'DELETE' });
      await fetchAll();
      showToast(a.toastCandDeleted);
    } catch {
      showToast(a.toastDeleteFail, 'error');
    }
  };

  const toggleCandidateRound = async (cand, field) => {
    try {
      await adminRequest(`/candidates/${cand.id}`, passcode, {
        method: 'PUT',
        body: JSON.stringify({ [field]: !cand[field] }),
      });
      await fetchAll();
    } catch {
      showToast(a.toastToggleFail, 'error');
    }
  };

  // Code actions
  const handleAddParticipant = async (event) => {
    event.preventDefault();
    const addedName = participant.name.trim();
    setAddingParticipant(true);
    try {
      const { code, attendee_number } = await adminRequest('/participants', passcode, {
        method: 'POST',
        body: JSON.stringify(participant),
      });
      setParticipant({ name: '', search_alias: '', organization: 'Unlisted' });
      setCodeFilter('all');
      setCodeBatch('');
      setCodeSearch('');
      setSelectedCodeKeys(new Set());
      setLastAddedParticipant({ code, attendee_number, name: addedName });
      await fetchAll();
      showToast(`${a.participantAdded} (${code})`);
    } catch {
      showToast(a.participantAddFailed, 'error');
    } finally {
      setAddingParticipant(false);
    }
  };

  const handleSyncRound2Codes = async () => {
    setGenerating(true);
    try {
      const res = await adminRequest('/codes/sync-round-2', passcode, { method: 'POST' });
      await fetchAll();
      showToast(res.count > 0 ? a.toastSyncR2Success : a.toastSyncR2AllSet);
    } catch {
      showToast(a.toastGenFail, 'error');
    } finally {
      setGenerating(false);
    }
  };

  const handleGenerateCodes = async (e) => {
    e.preventDefault();
    const label = genLabel.trim();
    if (!label) {
      showToast(a.codeBatchNameRequired, 'error');
      return;
    }
    setGenerating(true);
    try {
      const res = await adminRequest('/codes/generate', passcode, {
        method: 'POST',
        body: JSON.stringify({
          round: codeRoundTab,
          count: Number(genCount),
          prefix: genPrefix,
          label,
        }),
      });
      await fetchAll();
      setCodeBatch(label);
      setCodeFilter('all');
      setCodeSearch('');
      setSelectedCodeKeys(new Set());
      showToast(
        `${a.toastGenSuccessPrefix} ${num(res.count)} ${a.codesUnit} ${a.toastGenSuccessMid}${num(codeRoundTab)}`
      );
    } catch {
      showToast(a.toastGenFail, 'error');
    } finally {
      setGenerating(false);
    }
  };

  const handleToggleCodeUsed = async (codeObj, nextIsUsed) => {
    const key = `${codeObj.round}-${codeObj.id}`;
    setTogglingCodeKey(key);
    try {
      const res = await adminRequest(`/codes/${codeObj.id}`, passcode, {
        method: 'PATCH',
        body: JSON.stringify({ round: codeObj.round, is_used: nextIsUsed }),
      });
      await fetchAll();
      showToast(
        nextIsUsed
          ? a.toastCodeRevoked
          : res?.voided_votes > 0
          ? a.toastCodeReenabledVoteVoided
          : a.toastCodeReenabled
      );
    } catch {
      showToast(a.toastCodeToggleFail, 'error');
    } finally {
      setTogglingCodeKey(null);
    }
  };

  const handleDeleteCode = async (id, round) => {
    try {
      await adminRequest(`/codes/${id}?round=${round}`, passcode, { method: 'DELETE' });
      await fetchAll();
    } catch {
      showToast(a.toastDelUsedCodeFail, 'error');
    }
  };

  const codesInCurrentRound = useMemo(
    () => codes.filter((c) => c.round === codeRoundTab),
    [codes, codeRoundTab]
  );

  const batchNames = [...new Set(codesInCurrentRound.map((code) => code.label).filter(Boolean))].sort();
  const activeCodeBatch = batchNames.includes(codeBatch) ? codeBatch : '';

  const filteredCodes = useMemo(() => {
    const q = normalizeCodeSearch(codeSearch);
    return codesInCurrentRound.filter((c) => {
      if (activeCodeBatch && c.label !== activeCodeBatch) return false;
      if (codeFilter === 'unused' && c.is_used) return false;
      if (codeFilter === 'used' && !c.is_used) return false;
      return !q || [c.code, c.label, c.attendee_name, c.attendee_search_alias, c.organization]
        .some((value) => value && normalizeCodeSearch(value).includes(q));
    });
  }, [codesInCurrentRound, activeCodeBatch, codeFilter, codeSearch]);

  const selectableCodes = filteredCodes.filter((code) => !code.is_used);
  const selectedCodes = selectableCodes.filter((code) => selectedCodeKeys.has(`${code.round}-${code.id}`));
  const allVisibleSelected = selectableCodes.length > 0 && selectedCodes.length === selectableCodes.length;

  const setCodeSelection = (rows, checked) => {
    setSelectedCodeKeys((current) => {
      const next = new Set(current);
      for (const row of rows) {
        const key = `${row.round}-${row.id}`;
        if (checked) next.add(key);
        else next.delete(key);
      }
      return next;
    });
  };

  const handleDeleteSelectedCodes = async () => {
    if (!selectedCodes.length || !window.confirm(a.confirmDeleteCodeBatch.replace('{count}', num(selectedCodes.length)))) return;
    setDeletingCodes(true);
    try {
      const { count } = await adminRequest('/codes/delete-batch', passcode, {
        method: 'POST',
        body: JSON.stringify({ round: codeRoundTab, ids: selectedCodes.map((code) => code.id) }),
      });
      setCodeSelection(selectedCodes, false);
      await fetchAll();
      showToast(a.codeBatchDeleted.replace('{count}', num(count)));
    } catch {
      await fetchAll();
      showToast(a.codeBatchDeleteFailed, 'error');
    } finally {
      setDeletingCodes(false);
    }
  };

  const unusedCodesCurrentRound = useMemo(
    () => codesInCurrentRound.filter((c) => !c.is_used),
    [codesInCurrentRound]
  );

  const usedCodesCurrentRoundCount = codesInCurrentRound.length - unusedCodesCurrentRound.length;

  const copyText = async (text, idKey) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(idKey);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      showToast(a.toastClipboardFail, 'error');
    }
  };

  const handleExportCodesCsv = () => {
    const rows = buildCodesCsvRows(filteredCodes, window.location.origin);
    downloadCsv(`mvuac-codes-round${codeRoundTab}.csv`, rows);
  };

  const handleExportResultsCsv = (roundNum) => {
    const rData = roundNum === 1 ? overview?.round1 : overview?.round2;
    if (!rData) return;
    const rows =
      roundNum === 2
        ? [
            [
              'Rank',
              'Ballot #',
              'Name (KH)',
              'Name (EN)',
              'Generation',
              'President Votes',
              'Vice President Votes',
              'Secretary General Votes',
              'Total Role Votes',
              'Roles Awarded',
            ],
            ...rData.candidates.map((c, idx) => [
              idx + 1,
              c.ballot_number,
              c.name_km,
              c.name_en,
              c.generation_km,
              c.president_votes ?? 0,
              c.vice_president_votes ?? 0,
              c.secretary_general_votes ?? 0,
              c.votes,
              (c.roles_awarded || []).join('; '),
            ]),
          ]
        : [
            ['Rank', 'Ballot #', 'Name (KH)', 'Name (EN)', 'Generation', 'Votes', 'Percentage', 'Qualified'],
            ...rData.candidates.map((c, idx) => [
              idx + 1,
              c.ballot_number,
              c.name_km,
              c.name_en,
              c.generation_km,
              c.votes,
              `${c.percentage}%`,
              c.qualified ? 'YES' : 'NO',
            ]),
          ];
    downloadCsv(`mvuac-results-round${roundNum}.csv`, rows);
  };

  const handleResetRound = async () => {
    if (resetConfirmText !== 'RESET' || !resetRoundTarget) return;
    const target = resetRoundTarget;
    try {
      await adminRequest('/reset-round', passcode, {
        method: 'POST',
        body: JSON.stringify({ round: target, confirm: 'RESET' }),
      });
      setResetRoundTarget(null);
      setResetConfirmText('');
      await fetchAll();
      showToast(`${a.toastResetOkPrefix} ${num(target)} ${a.toastResetOkSuffix}`);
    } catch {
      showToast(a.toastResetFail, 'error');
    }
  };

  const labelTrackingCls = lang === 'en' ? 'uppercase tracking-wide' : '';

  // Passcode Lock Screen
  if (!authed) {
    return (
      <div className="min-h-screen bg-ceremonial-navy flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-3xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
          <div className="bg-slate-950 px-6 py-6 text-center text-white relative">
            {/* Language toggle on lock screen */}
            <div className="absolute top-4 right-4 inline-flex rounded-lg bg-white/10 p-0.5 border border-white/15">
              <button
                type="button"
                onClick={() => setLang('km')}
                className={`px-2 py-1 rounded-md text-xs font-bold cursor-pointer ${
                  lang === 'km' ? 'bg-amber-400 text-slate-950' : 'text-blue-200 hover:text-white'
                }`}
              >
                ខ្មែរ
              </button>
              <button
                type="button"
                onClick={() => setLang('en')}
                className={`px-2 py-1 rounded-md text-xs font-bold font-latin cursor-pointer ${
                  lang === 'en' ? 'bg-amber-400 text-slate-950' : 'text-blue-200 hover:text-white'
                }`}
              >
                EN
              </button>
            </div>

            <img
              src="/assets/logos/mvuac.png"
              alt="MVUAC"
              className="w-16 h-16 mx-auto rounded-full bg-white p-0.5 ring-2 ring-amber-400"
            />
            <h1 className="mt-3 text-lg sm:text-xl font-bold">{a.lockTitle}</h1>
            <p className="mt-1 text-xs text-blue-200/80">{a.lockSubtitle}</p>
          </div>

          <form onSubmit={handleUnlock} className="p-6 space-y-4">
            <div>
              <label
                htmlFor="admin-passcode"
                className="block text-sm font-semibold text-slate-700 mb-1.5"
              >
                {a.passcodeLabel}
              </label>
              <input
                id="admin-passcode"
                type="password"
                autoFocus
                required
                value={passInput}
                onChange={(e) => setPassInput(e.target.value)}
                placeholder={a.passcodePlaceholder}
                className="w-full px-4 py-3 rounded-xl border border-slate-300 text-slate-900 placeholder:font-khmer placeholder:tracking-normal focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20"
              />
            </div>
            {authError && (
              <p className="text-sm font-medium text-rose-600" role="alert">
                {authError}
              </p>
            )}
            <button
              type="submit"
              disabled={authLoading}
              className="w-full py-3 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold text-sm shadow-md transition-colors cursor-pointer disabled:opacity-60"
            >
              {authLoading ? a.verifyingBtn : a.unlockBtn}
            </button>
            <div className="text-center pt-1">
              <Link to="/" className="text-xs font-medium text-slate-500 hover:text-blue-700">
                {a.returnToBallot}
              </Link>
            </div>
          </form>
        </div>
      </div>
    );
  }

  const s = overview?.settings;
  const r1CandidatesRanked = overview?.round1?.candidates || [];
  const topR1Votes = r1CandidatesRanked.reduce((max, c) => Math.max(max, c.votes), 0);
  const r2CandidateCount = (overview?.candidates || []).filter((c) => c.in_round_2).length;
  const displayedCandidates = candSortByVotes
    ? [...(overview?.candidates || [])].sort(
        (x, y) => y.r1_votes - x.r1_votes || x.ballot_number - y.ballot_number
      )
    : overview?.candidates || [];

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      {/* Screen UI (hidden when printing voting slips) */}
      <div className="no-print">
        {/* Top Admin Header */}
        <header className="bg-ceremonial-navy text-white shadow-md">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <HeaderLogos compact />
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Shield className="w-4 h-4 text-amber-300" />
                  <h1 className="text-base sm:text-lg font-bold">{a.headerTitle}</h1>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-blue-200">
                  <Database className="w-3 h-3" />
                  <span>{overview?.db_mode === 'turso' ? a.dbTurso : a.dbLocal}</span>
                  {overview?.code_mode && (
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                        overview.code_mode === 'test'
                          ? 'bg-amber-400/20 text-amber-200 border border-amber-300/40'
                          : 'bg-emerald-400/20 text-emerald-200 border border-emerald-300/40'
                      }`}
                    >
                      {overview.code_mode === 'test'
                        ? lang === 'km'
                          ? 'កូដសាកល្បង (localhost)'
                          : 'Test Codes (localhost)'
                        : lang === 'km'
                        ? 'កូដផ្លូវការ (official_codes)'
                        : 'Official Codes (prod)'}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Link
                to="/"
                target="_blank"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold border border-white/15 transition-colors"
              >
                <span>{a.guestBallotBtn}</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </Link>
              <Link
                to="/results"
                target="_blank"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold transition-colors"
              >
                <span>{a.liveProjectorBtn}</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </Link>
              <button
                type="button"
                onClick={() => fetchAll()}
                className="p-2 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 cursor-pointer"
                title={a.refreshTitle}
                aria-label={a.refreshTitle}
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              </button>

              <div className="inline-flex rounded-lg bg-slate-950/40 p-0.5 border border-white/20">
                <button
                  type="button"
                  onClick={() => setLang('km')}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                    lang === 'km' ? 'bg-amber-400 text-slate-950' : 'text-blue-100 hover:text-white'
                  }`}
                >
                  ខ្មែរ
                </button>
                <button
                  type="button"
                  onClick={() => setLang('en')}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold font-latin cursor-pointer ${
                    lang === 'en' ? 'bg-amber-400 text-slate-950' : 'text-blue-100 hover:text-white'
                  }`}
                >
                  EN
                </button>
              </div>

              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-100 text-xs font-semibold border border-rose-400/30 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>{a.lockBtn}</span>
              </button>
            </div>
          </div>

          {/* Navigation Tabs */}
          <div className="max-w-7xl mx-auto px-4 sm:px-6 flex gap-1 overflow-x-auto border-t border-white/10">
            {[
              { id: 'control', label: a.tabControl, Icon: Sliders },
              {
                id: 'candidates',
                label: `${a.tabCandidates} (${num(overview?.candidates?.length ?? 0)})`,
                Icon: Users,
              },
              { id: 'codes', label: `${a.tabCodes} (${num(codes.length)})`, Icon: KeyRound },
              { id: 'tally', label: a.tabTally, Icon: BarChart3 },
            ].map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`inline-flex items-center gap-2 px-4 py-3 text-xs sm:text-sm font-semibold border-b-2 whitespace-nowrap transition-colors cursor-pointer ${
                  tab === id
                    ? 'border-amber-400 text-amber-300 bg-white/5'
                    : 'border-transparent text-blue-200 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </header>

        {/* Toast */}
        {toast && (
          <div className="fixed top-4 right-4 z-50">
            <div
              className={`px-4 py-3 rounded-xl shadow-lg text-sm font-semibold border ${
                toast.type === 'error'
                  ? 'bg-rose-600 text-white border-rose-500'
                  : 'bg-emerald-600 text-white border-emerald-500'
              }`}
            >
              {toast.msg}
            </div>
          </div>
        )}

        <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
          {/* TAB 1: ROUND & CONTROLS */}
          {tab === 'control' && s && (
            <div className="space-y-6">
              {/* Round Open / Close Lifecycle Controls */}
              <section className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 sm:p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">{a.lifecycleTitle}</h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {a.round1Title}: <strong>{num(overview.round1.total_votes)}</strong>{' '}
                      {t.votesUnit} ({num(overview.code_stats[1].used)}/
                      {num(overview.code_stats[1].total)} {a.usedSuffix}) • {a.round2Title}:{' '}
                      <strong>{num(overview.round2.total_votes)}</strong> {t.votesUnit} (
                      {num(overview.code_stats[2].used)}/{num(overview.code_stats[2].total)}{' '}
                      {a.usedSuffix})
                    </p>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border ${
                      s.status === 'not_started'
                        ? 'bg-sky-50 text-sky-900 border-sky-300'
                        : s.status === 'open'
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                        : s.status === 'waiting'
                        ? 'bg-amber-50 text-amber-800 border-amber-300'
                        : 'bg-rose-50 text-rose-800 border-rose-300'
                    }`}
                  >
                    {s.status === 'not_started' ? (
                      a.statusNotStartedTitle
                    ) : (
                      <>
                        {s.active_round === 1 ? t.round1Tab : t.round2Tab} •{' '}
                        {s.status === 'open'
                          ? a.statusOpenTitle
                          : s.status === 'waiting'
                          ? a.statusWaitingTitle
                          : a.statusClosedTitle}
                      </>
                    )}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
                  {/* Initial State: Not Started */}
                  <button
                    type="button"
                    disabled={savingSettings}
                    onClick={() => updateSettingsQuick({ active_round: 1, status: 'not_started' })}
                    className={`p-3.5 rounded-xl border-2 text-left transition-colors cursor-pointer disabled:opacity-50 ${
                      s.status === 'not_started'
                        ? 'border-sky-600 bg-sky-50 text-sky-950 shadow-xs'
                        : 'border-slate-200 hover:border-sky-400 bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <CalendarClock className="w-4 h-4 text-sky-600 shrink-0" />
                      {s.status === 'not_started' && (
                        <span className="px-1.5 py-0.5 rounded bg-sky-600 text-white text-[10px] font-bold">
                          {a.activeNowBadge}
                        </span>
                      )}
                    </div>
                    <p className="mt-2 font-bold text-sm">{a.notStartedBtn}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">{a.statusNotStartedDesc}</p>
                  </button>

                  {/* Open Round 1 */}
                  <button
                    type="button"
                    disabled={savingSettings}
                    onClick={() => updateSettingsQuick({ active_round: 1, status: 'open' })}
                    className={`p-3.5 rounded-xl border-2 text-left transition-colors cursor-pointer disabled:opacity-50 ${
                      s.active_round === 1 && s.status === 'open'
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-950 shadow-xs'
                        : 'border-slate-200 hover:border-emerald-400 bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Play className="w-4 h-4 text-emerald-600 shrink-0" />
                      {s.active_round === 1 && s.status === 'open' && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold">
                          {a.activeNowBadge}
                        </span>
                      )}
                    </div>
                    <p className="mt-2 font-bold text-sm">{a.openR1Btn}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">{a.statusOpenDesc}</p>
                  </button>

                  {/* Close Round 1 */}
                  <button
                    type="button"
                    disabled={savingSettings}
                    onClick={() => updateSettingsQuick({ active_round: 1, status: 'closed' })}
                    className={`p-3.5 rounded-xl border-2 text-left transition-colors cursor-pointer disabled:opacity-50 ${
                      s.active_round === 1 && s.status === 'closed'
                        ? 'border-rose-600 bg-rose-50 text-rose-950 shadow-xs'
                        : 'border-slate-200 hover:border-rose-400 bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Lock className="w-4 h-4 text-rose-600 shrink-0" />
                      {s.active_round === 1 && s.status === 'closed' && (
                        <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-bold">
                          {a.activeNowBadge}
                        </span>
                      )}
                    </div>
                    <p className="mt-2 font-bold text-sm">{a.closeR1Btn}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">{a.statusClosedDesc}</p>
                  </button>

                  {/* Open Round 2 */}
                  <button
                    type="button"
                    disabled={savingSettings || r2CandidateCount === 0}
                    onClick={() => updateSettingsQuick({ active_round: 2, status: 'open' })}
                    className={`p-3.5 rounded-xl border-2 text-left transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                      s.active_round === 2 && s.status === 'open'
                        ? 'border-amber-500 bg-amber-50 text-amber-950 shadow-xs'
                        : 'border-slate-200 hover:border-amber-400 bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Play className="w-4 h-4 text-amber-600 shrink-0" />
                      {s.active_round === 2 && s.status === 'open' && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 text-[10px] font-bold">
                          {a.activeNowBadge}
                        </span>
                      )}
                    </div>
                    <p className="mt-2 font-bold text-sm">{a.openR2Btn}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {r2CandidateCount === 0
                        ? a.r2NeedCandidatesHint
                        : `${num(r2CandidateCount)} ${t.peopleUnit}`}
                    </p>
                  </button>

                  {/* Close Round 2 */}
                  <button
                    type="button"
                    disabled={savingSettings}
                    onClick={() => updateSettingsQuick({ active_round: 2, status: 'closed' })}
                    className={`p-3.5 rounded-xl border-2 text-left transition-colors cursor-pointer disabled:opacity-50 ${
                      s.active_round === 2 && s.status === 'closed'
                        ? 'border-rose-600 bg-rose-50 text-rose-950 shadow-xs'
                        : 'border-slate-200 hover:border-rose-400 bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Lock className="w-4 h-4 text-rose-600 shrink-0" />
                      {s.active_round === 2 && s.status === 'closed' && (
                        <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-bold">
                          {a.activeNowBadge}
                        </span>
                      )}
                    </div>
                    <p className="mt-2 font-bold text-sm">{a.closeR2Btn}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">{a.statusClosedDesc}</p>
                  </button>

                  {/* Hold / Waiting */}
                  <button
                    type="button"
                    disabled={savingSettings}
                    onClick={() => updateSettingsQuick({ status: 'waiting' })}
                    className={`p-3.5 rounded-xl border-2 text-left transition-colors cursor-pointer disabled:opacity-50 ${
                      s.status === 'waiting'
                        ? 'border-blue-600 bg-blue-50 text-blue-950 shadow-xs'
                        : 'border-slate-200 hover:border-blue-400 bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Clock className="w-4 h-4 text-blue-600 shrink-0" />
                      {s.status === 'waiting' && (
                        <span className="px-1.5 py-0.5 rounded bg-blue-600 text-white text-[10px] font-bold">
                          {a.activeNowBadge}
                        </span>
                      )}
                    </div>
                    <p className="mt-2 font-bold text-sm">{a.holdWaitingBtn}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">{a.statusWaitingDesc}</p>
                  </button>
                </div>
              </section>

              {/* Commence Round 2: Direct Standing Candidate Selector Table (Ranked by Votes) */}
              <section className="bg-white rounded-2xl border-2 border-amber-300 shadow-xs overflow-hidden">
                <div className="p-5 sm:p-6 border-b border-amber-200/80 bg-amber-50/40 flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-amber-950">
                      <ArrowRightCircle className="w-5 h-5 text-amber-600 shrink-0" />
                      <h2 className="text-base font-bold">{a.commenceR2Title}</h2>
                    </div>
                    <p className="text-xs text-slate-600 mt-1">{a.commenceR2Subtitle}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={selectTopVotedR2}
                      className="px-3 py-1.5 rounded-lg bg-white hover:bg-amber-100 border border-amber-300 text-amber-950 text-xs font-semibold cursor-pointer"
                    >
                      {a.selectTopVotedBtn}
                    </button>
                    <button
                      type="button"
                      onClick={selectAllR2}
                      className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-xs font-semibold cursor-pointer"
                    >
                      {a.selectAllBtn}
                    </button>
                    <button
                      type="button"
                      onClick={clearR2Selection}
                      className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-600 text-xs font-semibold cursor-pointer"
                    >
                      {a.clearSelectionBtn}
                    </button>
                    <span className="px-2.5 py-1.5 rounded-lg bg-blue-900 text-amber-200 text-xs font-bold tabular-nums">
                      {a.selectedCountLabel}: {num(selectedR2Ids.length)}
                    </span>
                  </div>
                </div>

                {overview.round1.ties?.round1_cutoff && (
                  <div className="mx-5 mt-4 p-3 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <span>
                      {a.tieCutoffWarn}
                      {num(s.seats_count)}! {a.tieCutoffHint}
                    </span>
                  </div>
                )}

                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead
                      className={`bg-slate-50 text-xs text-slate-500 border-b border-slate-200 ${labelTrackingCls}`}
                    >
                      <tr>
                        <th className="px-4 py-3 w-12 text-center">{a.colR2}</th>
                        <th className="px-3 py-3 w-14">{a.colRank}</th>
                        <th className="px-4 py-3">{a.colCandidate}</th>
                        <th className="px-4 py-3 text-right">{a.colVotesOnly} (R1)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {r1CandidatesRanked.map((c, idx) => {
                        const isSelected = selectedR2Ids.includes(c.id);
                        const isLeader = topR1Votes > 0 && c.votes === topR1Votes;
                        const barPct =
                          topR1Votes > 0 && c.votes > 0
                            ? Math.max(6, Math.round((c.votes / topR1Votes) * 100))
                            : 0;

                        return (
                          <tr
                            key={c.id}
                            onClick={() => toggleSelectR2(c.id)}
                            className={`transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-amber-50/70 hover:bg-amber-50'
                                : 'hover:bg-slate-50'
                            }`}
                          >
                            <td
                              className="px-4 py-3 text-center"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={() => toggleSelectR2(c.id)}
                                className="w-4 h-4 accent-amber-500 cursor-pointer"
                                aria-label={`Select ${c.name_en} for Round 2`}
                              />
                            </td>
                            <td className="px-3 py-3">
                              <span
                                className={`inline-flex items-center justify-center w-7 h-7 rounded-lg text-xs font-extrabold tabular-nums ${
                                  isLeader
                                    ? 'bg-amber-400 text-slate-950 shadow-xs'
                                    : c.votes > 0
                                    ? 'bg-blue-100 text-blue-900'
                                    : 'bg-slate-100 text-slate-500'
                                }`}
                              >
                                {num(idx + 1)}
                              </span>
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-3">
                                <CandidateAvatar
                                  photoUrl={c.photo_url}
                                  nameKm={c.name_km}
                                  nameEn={c.name_en}
                                  ballotNumber={c.ballot_number}
                                  size="sm"
                                />
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-latin text-xs font-bold text-blue-800">
                                      #{lang === 'km' ? num(c.ballot_number) : String(c.ballot_number).padStart(2, '0')}
                                    </span>
                                    <span className="font-bold text-slate-900">
                                      {lang === 'km' ? c.name_km : c.name_en}
                                    </span>
                                    {isLeader && (
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[11px] font-extrabold">
                                        <Crown className="w-3 h-3" />
                                        {a.mostVotesBadge}
                                      </span>
                                    )}
                                    {c.in_round_2 && (
                                      <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                                        R2 ✓
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-xs text-slate-500 truncate">
                                    {lang === 'km' ? c.name_en : c.name_km}
                                    {(lang === 'km' ? c.generation_km : c.generation_en)
                                      ? ` • ${lang === 'km' ? c.generation_km : c.generation_en}`
                                      : ''}
                                  </p>
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3 text-right w-48">
                              <div className="flex items-baseline justify-end gap-2">
                                <span className="text-base font-extrabold text-blue-900 tabular-nums">
                                  {num(c.votes)}
                                </span>
                                <span className="text-xs text-slate-500 tabular-nums w-11">
                                  {c.percentage}%
                                </span>
                              </div>
                              <div className="mt-1 h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all duration-300 ${
                                    isLeader ? 'bg-amber-500' : 'bg-blue-600'
                                  }`}
                                  style={{ width: `${barPct}%` }}
                                />
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="p-5 border-t border-slate-200 bg-slate-50/70 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                  <div className="space-y-2 text-xs text-slate-700">
                    <label className="flex items-center gap-2 font-medium cursor-pointer">
                      <input
                        type="checkbox"
                        checked={r2GenerateCodes}
                        onChange={(e) => setR2GenerateCodes(e.target.checked)}
                        className="w-4 h-4 accent-blue-700"
                      />
                      <span>{a.optGenR2Codes}</span>
                    </label>
                    <label className="flex items-center gap-2 font-medium cursor-pointer">
                      <input
                        type="checkbox"
                        checked={r2OpenImmediately}
                        onChange={(e) => setR2OpenImmediately(e.target.checked)}
                        className="w-4 h-4 accent-amber-500"
                      />
                      <span>{a.optOpenR2Now}</span>
                    </label>
                  </div>

                  <button
                    type="button"
                    disabled={selectedR2Ids.length === 0 || advancingR2}
                    onClick={handleAdvanceRound2}
                    className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-sm shadow-sm transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
                  >
                    {advancingR2 ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <ArrowRightCircle className="w-4 h-4" />
                    )}
                    <span>
                      {a.commenceR2BtnPrefix} {num(selectedR2Ids.length)} {a.commenceR2BtnSuffix}
                    </span>
                  </button>
                </div>
              </section>

              {/* Event Metadata Editor */}
              {settingsForm && (
                <section className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 sm:p-6">
                  <h2 className="text-base font-bold text-slate-900 mb-4">
                    {a.eventDetailsTitle}
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        {a.titleKmLabel}
                      </label>
                      <input
                        type="text"
                        value={settingsForm.title_km}
                        onChange={(e) =>
                          setSettingsForm((f) => ({ ...f, title_km: e.target.value }))
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-300"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        {a.titleEnLabel}
                      </label>
                      <input
                        type="text"
                        value={settingsForm.title_en}
                        onChange={(e) =>
                          setSettingsForm((f) => ({ ...f, title_en: e.target.value }))
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-300"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        {a.dateKmLabel}
                      </label>
                      <input
                        type="text"
                        value={settingsForm.event_date_km}
                        onChange={(e) =>
                          setSettingsForm((f) => ({ ...f, event_date_km: e.target.value }))
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-300"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        {a.dateEnLabel}
                      </label>
                      <input
                        type="text"
                        value={settingsForm.event_date_en}
                        onChange={(e) =>
                          setSettingsForm((f) => ({ ...f, event_date_en: e.target.value }))
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-300"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        {a.venueKmLabel}
                      </label>
                      <input
                        type="text"
                        value={settingsForm.venue_km}
                        onChange={(e) =>
                          setSettingsForm((f) => ({ ...f, venue_km: e.target.value }))
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-300"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        {a.venueEnLabel}
                      </label>
                      <input
                        type="text"
                        value={settingsForm.venue_en}
                        onChange={(e) =>
                          setSettingsForm((f) => ({ ...f, venue_en: e.target.value }))
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-300"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        {a.seatsCountLabel}
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={50}
                        value={settingsForm.seats_count}
                        onChange={(e) =>
                          setSettingsForm((f) => ({ ...f, seats_count: Number(e.target.value) }))
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-300"
                      />
                    </div>
                  </div>
                  <div className="mt-4 flex justify-end">
                    <button
                      type="button"
                      disabled={savingSettings}
                      onClick={() => updateSettingsQuick(settingsForm)}
                      className="px-5 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold cursor-pointer"
                    >
                      {a.saveDetailsBtn}
                    </button>
                  </div>
                </section>
              )}
            </div>
          )}

          {/* TAB 2: CANDIDATES */}
          {tab === 'candidates' && overview && (
            <section className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
              <div className="p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900">{a.manageCandidatesTitle}</h2>
                  <p className="text-xs text-slate-500 mt-0.5">{a.manageCandidatesDesc}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCandSortByVotes((prev) => !prev)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border text-xs sm:text-sm font-semibold cursor-pointer transition-colors ${
                      candSortByVotes
                        ? 'bg-amber-50 border-amber-400 text-amber-950'
                        : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <ArrowUpDown className="w-4 h-4" />
                    <span>{candSortByVotes ? a.sortByNumberBtn : a.sortByVotesBtn}</span>
                  </button>
                  <button
                    type="button"
                    onClick={openAddCandidate}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{a.addCandidateBtn}</span>
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead
                    className={`bg-slate-50 text-xs text-slate-500 border-b border-slate-200 ${labelTrackingCls}`}
                  >
                    <tr>
                      <th className="px-4 py-3">{a.colBallotNo}</th>
                      <th className="px-4 py-3">{a.colCandidate}</th>
                      <th className="px-4 py-3">{a.colGenRole}</th>
                      <th className="px-4 py-3 text-center">{a.colR1}</th>
                      <th className="px-4 py-3 text-center">{a.colR2}</th>
                      <th className="px-4 py-3 text-right">{a.colVotes}</th>
                      <th className="px-4 py-3 text-right">{a.colActions}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {displayedCandidates.map((c) => {
                      const isTopLeader = topR1Votes > 0 && c.r1_votes === topR1Votes;
                      return (
                        <tr
                          key={c.id}
                          className={
                            isTopLeader ? 'bg-amber-50/45 hover:bg-amber-50/70' : 'hover:bg-slate-50/70'
                          }
                        >
                          <td className="px-4 py-3 font-latin font-bold text-blue-900">
                            #{lang === 'km' ? num(c.ballot_number) : String(c.ballot_number).padStart(2, '0')}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-3">
                              <CandidateAvatar
                                photoUrl={c.photo_url}
                                nameKm={c.name_km}
                                nameEn={c.name_en}
                                ballotNumber={c.ballot_number}
                                size="sm"
                              />
                              <div>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <p className="font-bold text-slate-900">
                                    {lang === 'km' ? c.name_km : c.name_en}
                                  </p>
                                  {isTopLeader && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-extrabold">
                                      <Crown className="w-3 h-3" />
                                      {a.mostVotesBadge}
                                    </span>
                                  )}
                                </div>
                                <p className="text-xs text-slate-500">
                                  {lang === 'km' ? c.name_en : c.name_km}
                                </p>
                              </div>
                            </div>
                          </td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          <p className="font-medium text-slate-800">
                            {(lang === 'km' ? c.generation_km : c.generation_en) || '—'}
                          </p>
                          <p className="text-slate-500">
                            {(lang === 'km' ? c.role_km : c.role_en) || '—'}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-center">
                          <input
                            type="checkbox"
                            checked={c.in_round_1}
                            onChange={() => toggleCandidateRound(c, 'in_round_1')}
                            className="w-4 h-4 accent-blue-700 cursor-pointer"
                            aria-label={`${a.colR1}: ${c.name_km}`}
                          />
                        </td>
                        <td className="px-4 py-3 text-center">
                          <input
                            type="checkbox"
                            checked={c.in_round_2}
                            onChange={() => toggleCandidateRound(c, 'in_round_2')}
                            className="w-4 h-4 accent-amber-500 cursor-pointer"
                            aria-label={`${a.colR2}: ${c.name_km}`}
                          />
                        </td>
                        <td className="px-4 py-3 text-right font-bold tabular-nums">
                          <span className="text-blue-800">{num(c.r1_votes)}</span>
                          <span className="text-slate-300 mx-1">/</span>
                          <span className="text-amber-700">{num(c.r2_votes)}</span>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openEditCandidate(c)}
                            className="p-2 rounded-lg text-slate-500 hover:text-blue-700 hover:bg-blue-50 cursor-pointer"
                            title={a.editBtn}
                            aria-label={a.editBtn}
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteCandidate(c)}
                            className="p-2 rounded-lg text-slate-500 hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                            title={a.deleteBtn}
                            aria-label={a.deleteBtn}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* TAB 3: VOTING CODES */}
          {tab === 'codes' && (
            <div className="space-y-6">
              {/* Generator Bar */}
              <section className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                  <div className="inline-flex rounded-xl bg-slate-100 p-1">
                    {[1, 2].map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => {
                          setCodeRoundTab(r);
                          setCodeBatch('');
                          setSelectedCodeKeys(new Set());
                          setGenPrefix(r === 1 ? '' : 'ROUND2');
                        }}
                        className={`px-4 py-1.5 rounded-lg text-xs sm:text-sm font-bold cursor-pointer ${
                          codeRoundTab === r
                            ? 'bg-blue-700 text-white shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {lang === 'km'
                          ? `${a.roundCodesLabel}${num(r)} (${num(overview?.code_stats[r]?.used ?? 0)}/${num(overview?.code_stats[r]?.total ?? 0)} ${a.usedSuffix})`
                          : `Round ${r} Codes (${overview?.code_stats[r]?.used ?? 0}/${overview?.code_stats[r]?.total ?? 0} ${a.usedSuffix})`}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {codeRoundTab === 2 && (
                      <button
                        type="button"
                        disabled={generating}
                        onClick={handleSyncRound2Codes}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        <KeyRound className="w-4 h-4" />
                        <span>{a.syncR2CodesBtn}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        copyText(
                          unusedCodesCurrentRound.map((c) => c.code).join('\n'),
                          'copy-all'
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold cursor-pointer"
                    >
                      {copiedId === 'copy-all' ? (
                        <Check className="w-4 h-4 text-emerald-600" />
                      ) : (
                        <Copy className="w-4 h-4" />
                      )}
                      <span>
                        {a.copyUnusedBtn} ({num(unusedCodesCurrentRound.length)})
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={handleExportCodesCsv}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold cursor-pointer"
                    >
                      <Download className="w-4 h-4" />
                      <span>{a.exportCsvBtn}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-blue-900 text-white text-xs font-semibold cursor-pointer"
                    >
                      <Printer className="w-4 h-4" />
                      <span>{a.printSlipsBtn}</span>
                    </button>
                  </div>
                </div>

                {codeRoundTab === 1 && overview?.code_mode === 'official' && (
                  <form onSubmit={handleAddParticipant} className="mb-4 rounded-xl border border-blue-200 bg-blue-50/60 p-4">
                    <h2 className="mb-3 text-sm font-bold text-slate-900">{a.participantAddHeading}</h2>
                    <fieldset disabled={addingParticipant} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[1fr_1fr_10rem_auto] xl:items-end">
                      <label className="text-xs font-semibold text-slate-700">
                        {a.participantNameLabel}
                        <input required maxLength={160} value={participant.name}
                          onChange={(event) => setParticipant({ ...participant, name: event.target.value })}
                          className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" />
                      </label>
                      <label className="text-xs font-semibold text-slate-700">
                        {a.participantAliasLabel}
                        <input maxLength={160} value={participant.search_alias}
                          onChange={(event) => setParticipant({ ...participant, search_alias: event.target.value })}
                          className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" />
                      </label>
                      <label className="text-xs font-semibold text-slate-700">
                        {a.codeOrganizationColumn}
                        <select value={participant.organization}
                          onChange={(event) => setParticipant({ ...participant, organization: event.target.value })}
                          className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
                          {['Unlisted', 'MVU'].map((organization) => (
                            <option key={organization} value={organization}>{organization}</option>
                          ))}
                        </select>
                      </label>
                      <button type="submit" className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50">
                        {addingParticipant ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                        {a.participantAddButton}
                      </button>
                    </fieldset>
                    {lastAddedParticipant && (
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs text-emerald-950">
                        <div className="flex flex-wrap items-center gap-2">
                          <Check className="h-4 w-4 text-emerald-600 shrink-0" />
                          <span className="font-bold">
                            #{num(lastAddedParticipant.attendee_number)} {lastAddedParticipant.name}
                          </span>
                          <code className="rounded bg-white px-2 py-0.5 font-latin font-bold tracking-wider text-blue-900 border border-emerald-200">
                            {lastAddedParticipant.code}
                          </code>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => copyText(lastAddedParticipant.code, 'added-code')}
                            className="rounded-md bg-blue-700 px-2.5 py-1 font-semibold text-white hover:bg-blue-800 cursor-pointer"
                          >
                            {copiedId === 'added-code' ? a.copiedBtn : a.copyLinkBtn}
                          </button>
                          <button
                            type="button"
                            onClick={() => setLastAddedParticipant(null)}
                            className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                            aria-label={t.closeBtn}
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    )}
                  </form>
                )}

                <form
                  onSubmit={handleGenerateCodes}
                  className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end pt-3 border-t border-slate-200"
                >
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      {a.qtyLabel}
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={500}
                      value={genCount}
                      onChange={(e) => setGenCount(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      {a.prefixLabel}
                    </label>
                    <input
                      type="text"
                      maxLength={8}
                      value={genPrefix}
                      onChange={(e) => setGenPrefix(e.target.value.toUpperCase())}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-latin uppercase"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      {a.noteLabel}
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={60}
                      aria-label={a.noteLabel}
                      placeholder={a.notePlaceholder}
                      value={genLabel}
                      onChange={(e) => setGenLabel(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm placeholder:font-khmer"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={generating}
                    className="px-4 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    {generating ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Plus className="w-4 h-4" />
                    )}
                    <span>{a.generateCodesBtn}</span>
                  </button>
                </form>
              </section>

              {/* Code Status KPI Summary Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {[
                  {
                    id: 'all',
                    label: a.statTotalCodes,
                    count: codesInCurrentRound.length,
                    cls: 'border-slate-200 bg-white text-slate-900',
                    activeCls: 'border-slate-900 bg-slate-900 text-white',
                  },
                  {
                    id: 'unused',
                    label: a.statAvailableCodes,
                    count: unusedCodesCurrentRound.length,
                    cls: 'border-emerald-200 bg-emerald-50/60 text-emerald-950',
                    activeCls: 'border-emerald-600 bg-emerald-600 text-white',
                  },
                  {
                    id: 'used',
                    label: a.statUsedCodes,
                    count: usedCodesCurrentRoundCount,
                    cls: 'border-rose-200 bg-rose-50/60 text-rose-950',
                    activeCls: 'border-rose-600 bg-rose-600 text-white',
                  },
                ].map((card) => (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => setCodeFilter(card.id)}
                    className={`rounded-2xl border-2 p-4 text-left transition-colors cursor-pointer ${
                      codeFilter === card.id ? card.activeCls : card.cls
                    }`}
                  >
                    <p className="text-xs font-semibold opacity-80">{card.label}</p>
                    <p className="mt-1 text-2xl font-extrabold tabular-nums">{num(card.count)}</p>
                  </button>
                ))}
              </div>

              {/* Code List */}
              <section className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    {[
                      { id: 'all', label: a.filterAll },
                      { id: 'unused', label: a.filterUnused },
                      { id: 'used', label: a.filterUsed },
                    ].map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setCodeFilter(f.id)}
                        className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                          codeFilter === f.id
                            ? 'bg-slate-900 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                    {batchNames.length > 0 && (
                      <select
                        aria-label={a.codeBatchFilterLabel}
                        value={activeCodeBatch}
                        onChange={(event) => {
                          setCodeBatch(event.target.value);
                          setSelectedCodeKeys(new Set());
                        }}
                        className="max-w-56 rounded-lg border border-slate-300 px-2 py-1 text-xs"
                      >
                        <option value="">{a.codeBatchFilterLabel}</option>
                        {batchNames.map((name) => <option key={name}>{name}</option>)}
                      </select>
                    )}
                    <button
                      type="button"
                      disabled={deletingCodes || selectedCodes.length === 0}
                      onClick={handleDeleteSelectedCodes}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {a.deleteSelectedCodes} ({num(selectedCodes.length)})
                    </button>
                  </div>

                  <div className="flex items-center gap-3 flex-1 sm:flex-initial justify-end">
                    <div className="relative w-full sm:w-56">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="search"
                        value={codeSearch}
                        onChange={(e) => setCodeSearch(e.target.value)}
                        placeholder={a.codeSearchPlaceholder}
                        aria-label={a.codeSearchPlaceholder}
                        className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 text-xs placeholder:font-khmer focus:outline-none focus:border-blue-600"
                      />
                    </div>
                    <span className="text-xs text-slate-500 whitespace-nowrap">
                      {a.showingCodesPrefix} {num(filteredCodes.length)} {a.codesUnit}
                    </span>
                  </div>
                </div>

                <div className="max-h-[540px] overflow-auto">
                  <table className="w-full min-w-[740px] text-left text-sm">
                    <thead className="sticky top-0 z-10 bg-slate-100 text-xs font-semibold text-slate-700">
                      <tr>
                        <th scope="col" className="w-10 py-3 pl-4">
                          <input type="checkbox" aria-label={a.selectVisibleUnusedCodes}
                            checked={allVisibleSelected} disabled={deletingCodes || selectableCodes.length === 0}
                            ref={(input) => { if (input) input.indeterminate = !allVisibleSelected && selectedCodes.length > 0; }}
                            onChange={(event) => setCodeSelection(selectableCodes, event.target.checked)} />
                        </th>
                        <th scope="col" className="w-16 whitespace-nowrap px-4 py-3">{a.codeNumberColumn}</th>
                        <th scope="col" className="min-w-[220px] px-4 py-3">{a.codeAttendeeColumn}</th>
                        <th scope="col" className="px-4 py-3">{a.codeOrganizationColumn}</th>
                        <th scope="col" className="px-4 py-3">{a.codeValueColumn}</th>
                        <th scope="col" className="px-4 py-3">{a.codeStatusColumn}</th>
                        <th scope="col" className="px-4 py-3">{a.codeActionsColumn}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredCodes.map((c) => {
                        const rowKey = `${c.round}-${c.id}`;
                        const isBusy = togglingCodeKey === rowKey;
                        const isJustAdded = lastAddedParticipant?.code === c.code;
                        return (
                          <tr
                            key={rowKey}
                            className={
                              isJustAdded
                                ? 'bg-emerald-50/80 hover:bg-emerald-50'
                                : 'even:bg-slate-50/70 hover:bg-blue-50/60'
                            }
                          >
                            <td className="py-3 pl-4">
                              <input type="checkbox" aria-label={`${a.selectCode} ${c.code}`}
                                checked={!c.is_used && selectedCodeKeys.has(rowKey)} disabled={deletingCodes || c.is_used}
                                onChange={(event) => setCodeSelection([c], event.target.checked)} />
                            </td>
                            <td className="px-4 py-3 tabular-nums text-slate-700">
                              {c.attendee_number == null ? '—' : num(c.attendee_number)}
                            </td>
                            <th scope="row" className="px-4 py-3 font-semibold leading-relaxed text-slate-900">
                              {c.attendee_name || c.label || (c.attendee_name === null ? a.codeUnassigned : '—')}
                              {c.attendee_search_alias && (
                                <span lang="en" className="block text-xs font-normal text-slate-600">
                                  {c.attendee_search_alias}
                                </span>
                              )}
                            </th>
                            <td className="whitespace-nowrap px-4 py-3 text-slate-700">{c.organization || '—'}</td>
                            <td className="whitespace-nowrap px-4 py-3">
                              <code
                                className={`font-latin font-bold text-sm tracking-wider ${
                                  c.is_used ? 'text-slate-500 line-through' : 'text-slate-900'
                                }`}
                              >
                                {c.code}
                              </code>
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 text-xs">
                              <span
                                className={`px-1.5 py-0.5 rounded font-semibold ${
                                  c.is_used
                                    ? 'bg-rose-100 text-rose-700'
                                    : 'bg-emerald-100 text-emerald-800'
                                }`}
                              >
                                {c.is_used ? a.statusUsed : a.statusReady}
                              </span>
                            </td>
                            <td className="whitespace-nowrap px-4 py-3">
                              <div className="flex items-center gap-1">
                                {!c.is_used ? (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => copyText(c.code, `code-${rowKey}`)}
                                      className="px-2 py-1.5 rounded-lg text-[11px] font-semibold bg-slate-100 hover:bg-blue-100 text-slate-700 hover:text-blue-900 cursor-pointer"
                                    >
                                      {copiedId === `code-${rowKey}` ? a.copiedBtn : a.copyLinkBtn}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => handleToggleCodeUsed(c, true)}
                                      className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-semibold bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 cursor-pointer disabled:opacity-50"
                                      title={a.revokeCodeTitle}
                                    >
                                      <Ban className="w-3 h-3" />
                                      <span>{a.revokeCodeBtn}</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteCode(c.id, c.round)}
                                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                      title={a.deleteCodeTitle}
                                      aria-label={a.deleteCodeTitle}
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleToggleCodeUsed(c, false)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 cursor-pointer disabled:opacity-50"
                                    title={a.makeAvailableTitle}
                                  >
                                    <RotateCcw className="w-3 h-3" />
                                    <span>{a.makeAvailableBtn}</span>
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                      {filteredCodes.length === 0 && (
                        <tr>
                          <td colSpan={7} className="py-8 text-center text-sm text-slate-600">{a.noCodesView}</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          {/* TAB 4: TALLY & RESET */}
          {tab === 'tally' && overview && (
            <div className="space-y-6">
              {[1, 2].map((rNum) => {
                const rData = rNum === 1 ? overview.round1 : overview.round2;
                return (
                  <section
                    key={rNum}
                    className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden"
                  >
                    <div className="p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h2 className="text-base font-bold text-slate-900">
                          {lang === 'km'
                            ? `${a.tallyHeadingPrefix}${num(rNum)} (${num(rData.total_votes)} ${t.votesUnit} • ${num(rData.used_codes)}/${num(rData.total_codes)} ${a.usedSuffix})`
                            : `Round ${rNum} Official Tally (${rData.total_votes} ${t.votesUnit} • ${rData.used_codes}/${rData.total_codes} codes used)`}
                        </h2>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleExportResultsCsv(rNum)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 hover:bg-slate-50 text-xs font-semibold cursor-pointer"
                        >
                          <Download className="w-4 h-4" />
                          <span>{a.exportCsvBtn}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setResetRoundTarget(rNum);
                            setResetConfirmText('');
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-semibold cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                          <span>
                            {a.resetRoundBtn}
                            {num(rNum)}
                          </span>
                        </button>
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-sm text-left">
                        <thead
                          className={`bg-slate-50 text-xs text-slate-500 border-b border-slate-200 ${labelTrackingCls}`}
                        >
                          <tr>
                            <th className="px-4 py-2.5">{a.colRank}</th>
                            <th className="px-4 py-2.5">{a.colBallotNo}</th>
                            <th className="px-4 py-2.5">{a.colCandidate}</th>
                            {rNum === 2 ? (
                              <>
                                <th className="px-3 py-2.5 text-right">{a.badgePresident}</th>
                                <th className="px-3 py-2.5 text-right">{a.badgeVp}</th>
                                <th className="px-3 py-2.5 text-right">{a.badgeSg}</th>
                              </>
                            ) : (
                              <>
                                <th className="px-4 py-2.5 text-right">{a.colVotesOnly}</th>
                                <th className="px-4 py-2.5 text-right">%</th>
                              </>
                            )}
                            <th className="px-4 py-2.5 text-right">{a.colStatus}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {rData.candidates.map((c, idx) => (
                            <tr key={c.id} className={c.qualified ? 'bg-emerald-50/40' : ''}>
                              <td className="px-4 py-2.5 font-bold">{num(idx + 1)}</td>
                              <td className="px-4 py-2.5 font-latin font-semibold text-blue-900">
                                #{lang === 'km' ? num(c.ballot_number) : String(c.ballot_number).padStart(2, '0')}
                              </td>
                              <td className="px-4 py-2.5 font-semibold text-slate-900">
                                {lang === 'km' ? c.name_km : c.name_en}{' '}
                                <span className="text-xs font-normal text-slate-500">
                                  ({lang === 'km' ? c.name_en : c.name_km})
                                </span>
                              </td>
                              {rNum === 2 ? (
                                <>
                                  <td className="px-3 py-2.5 text-right font-bold tabular-nums text-amber-700">
                                    {num(c.president_votes ?? 0)}
                                  </td>
                                  <td className="px-3 py-2.5 text-right font-bold tabular-nums text-blue-700">
                                    {num(c.vice_president_votes ?? 0)}
                                  </td>
                                  <td className="px-3 py-2.5 text-right font-bold tabular-nums text-emerald-700">
                                    {num(c.secretary_general_votes ?? 0)}
                                  </td>
                                </>
                              ) : (
                                <>
                                  <td className="px-4 py-2.5 text-right font-bold tabular-nums">
                                    {num(c.votes)}
                                  </td>
                                  <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">
                                    {c.percentage}%
                                  </td>
                                </>
                              )}
                              <td className="px-4 py-2.5 text-right">
                                {rNum === 1 ? (
                                  c.qualified ? (
                                    <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800">
                                      {a.badgeQualified}
                                    </span>
                                  ) : (
                                    <span className="text-xs text-slate-400">—</span>
                                  )
                                ) : (c.roles_awarded || []).length > 0 ? (
                                  <div className="inline-flex flex-wrap justify-end gap-1">
                                    {(c.roles_awarded || []).map((roleTag) => (
                                      <span
                                        key={roleTag}
                                        className="px-2 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800"
                                      >
                                        {roleTag === 'president'
                                          ? a.badgePresident
                                          : roleTag === 'vice_president'
                                          ? a.badgeVp
                                          : roleTag === 'secretary_general'
                                          ? a.badgeSg
                                          : a.badgeTied}
                                      </span>
                                    ))}
                                  </div>
                                ) : (
                                  <span className="text-xs text-slate-400">—</span>
                                )}
                              </td>
                            </tr>
                          ))}
                          {rData.candidates.length === 0 && (
                            <tr>
                              <td colSpan={rNum === 2 ? 7 : 6} className="px-4 py-8 text-center text-slate-400">
                                {a.noCandInRound}
                                {num(rNum)}
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </section>
                );
              })}
            </div>
          )}
        </main>
      </div>

      {/* PRINT-ONLY CUT-OUT VOTING SLIPS (for handing out at Sakura Buffet tables!) */}
      {(() => {
        const printableCodes = codeFilter === 'used' ? filteredCodes : selectableCodes;
        return (
          <div className="hidden print-only p-4 bg-white text-slate-900">
            <h2 className="text-base font-bold mb-3">
              {a.printTitlePrefix}
              {num(codeRoundTab)} ({num(printableCodes.length)}{' '}
              {codeFilter === 'used' ? a.filterUsed : a.printUnusedLabel})
            </h2>
            <div className="grid grid-cols-3 gap-3">
              {printableCodes.map((c) => {
                const slipName = getCodeDisplayName(c);
                const metaParts = [
                  c.attendee_number != null ? `#${num(c.attendee_number)}` : null,
                  c.organization || null,
                ].filter(Boolean);
                return (
                  <div
                    key={`${c.round}-${c.id}`}
                    className="border border-dashed border-slate-500 rounded-lg p-3 text-center break-inside-avoid flex flex-col justify-between"
                  >
                    <div className="flex items-center justify-between gap-1 text-[10px] font-bold text-slate-600">
                      <span className="truncate">
                        {a.printSlipHeader}
                        {num(codeRoundTab)}
                      </span>
                      {metaParts.length > 0 && (
                        <span className="shrink-0 font-semibold text-slate-700">
                          {metaParts.join(' • ')}
                        </span>
                      )}
                    </div>

                    {slipName && (
                      <div className="mt-1.5">
                        <p className="text-xs font-bold text-slate-950 leading-snug break-words">
                          {slipName}
                        </p>
                        {c.attendee_search_alias && (
                          <p
                            lang="en"
                            className="text-[10px] text-slate-600 leading-tight mt-0.5 break-words"
                          >
                            {c.attendee_search_alias}
                          </p>
                        )}
                      </div>
                    )}

                    <p className="my-2 text-lg font-latin font-extrabold tracking-widest border border-slate-300 rounded py-1 bg-slate-50">
                      {c.code}
                    </p>
                    <p className="text-[10px] text-slate-500 break-all">
                      {window.location.origin}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}

      {/* Candidate Create / Edit Modal */}
      {candModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-4 no-print">
          <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl bg-white shadow-2xl overflow-hidden">
            <div className="bg-ceremonial-navy px-5 py-4 text-white flex items-center justify-between">
              <h3 className="font-bold text-base">
                {editingCand
                  ? `${a.candModalEdit}${num(editingCand.ballot_number)}`
                  : a.candModalAdd}
              </h3>
              <button
                type="button"
                onClick={() => setCandModalOpen(false)}
                className="p-1 rounded-lg hover:bg-white/10 cursor-pointer"
                aria-label={t.closeBtn}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveCandidate} className="p-5 overflow-y-auto space-y-4 text-sm">
              {/* Portrait upload */}
              <div className="flex items-center gap-4">
                <CandidateAvatar
                  photoUrl={candForm.photo_url}
                  nameKm={candForm.name_km}
                  nameEn={candForm.name_en}
                  ballotNumber={candForm.ballot_number || 0}
                  size="md"
                />
                <div className="flex-1 space-y-2">
                  <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold text-xs cursor-pointer">
                    <Upload className="w-4 h-4" />
                    <span>{a.uploadPhotoBtn}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handlePhotoFileChange}
                      className="hidden"
                    />
                  </label>
                  <input
                    type="text"
                    placeholder={a.photoUrlPlaceholder}
                    value={candForm.photo_url.startsWith('data:') ? '' : candForm.photo_url}
                    onChange={(e) => setCandForm((f) => ({ ...f, photo_url: e.target.value }))}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-xs placeholder:font-khmer"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    {a.fieldBallotNo}
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    value={candForm.ballot_number}
                    onChange={(e) =>
                      setCandForm((f) => ({ ...f, ballot_number: Number(e.target.value) }))
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    {a.fieldNameKm}
                  </label>
                  <input
                    type="text"
                    required
                    value={candForm.name_km}
                    onChange={(e) => setCandForm((f) => ({ ...f, name_km: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    {a.fieldNameEn}
                  </label>
                  <input
                    type="text"
                    value={candForm.name_en}
                    onChange={(e) => setCandForm((f) => ({ ...f, name_en: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    {a.fieldGenKm}
                  </label>
                  <input
                    type="text"
                    placeholder="ជំនាន់ទី១ (១៩៩៣–១៩៩៧)"
                    value={candForm.generation_km}
                    onChange={(e) => setCandForm((f) => ({ ...f, generation_km: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    {a.fieldGenEn}
                  </label>
                  <input
                    type="text"
                    placeholder="Batch 1 (1993–1997)"
                    value={candForm.generation_en}
                    onChange={(e) => setCandForm((f) => ({ ...f, generation_en: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    {a.fieldRoleKm}
                  </label>
                  <input
                    type="text"
                    value={candForm.role_km}
                    onChange={(e) => setCandForm((f) => ({ ...f, role_km: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    {a.fieldRoleEn}
                  </label>
                  <input
                    type="text"
                    value={candForm.role_en}
                    onChange={(e) => setCandForm((f) => ({ ...f, role_en: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    {a.fieldBioKm}
                  </label>
                  <textarea
                    rows={3}
                    value={candForm.bio_km}
                    onChange={(e) => setCandForm((f) => ({ ...f, bio_km: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    {a.fieldBioEn}
                  </label>
                  <textarea
                    rows={3}
                    value={candForm.bio_en}
                    onChange={(e) => setCandForm((f) => ({ ...f, bio_en: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-6 pt-1">
                <label className="inline-flex items-center gap-2 font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={candForm.in_round_1}
                    onChange={(e) => setCandForm((f) => ({ ...f, in_round_1: e.target.checked }))}
                    className="w-4 h-4 accent-blue-700"
                  />
                  <span>{a.eligibleR1}</span>
                </label>
                <label className="inline-flex items-center gap-2 font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={candForm.in_round_2}
                    onChange={(e) => setCandForm((f) => ({ ...f, in_round_2: e.target.checked }))}
                    className="w-4 h-4 accent-amber-500"
                  />
                  <span>{a.qualifiedR2}</span>
                </label>
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setCandModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 font-semibold cursor-pointer"
                >
                  {a.cancelBtn}
                </button>
                <button
                  type="submit"
                  disabled={savingCand}
                  className="px-5 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-semibold cursor-pointer disabled:opacity-50"
                >
                  {savingCand ? a.savingBtn : a.saveCandidateBtn}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Destructive Reset Confirmation Modal */}
      {resetRoundTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-4 no-print">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl p-6 space-y-4">
            <div className="flex items-center gap-2 text-rose-700">
              <AlertTriangle className="w-6 h-6" />
              <h3 className="text-lg font-bold">
                {a.resetModalTitle}
                {num(resetRoundTarget)} {a.resetModalTitleSuffix}
              </h3>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed">
              {a.resetModalBody1}{' '}
              <strong>
                {a.resetModalRoundLabel} {num(resetRoundTarget)}
              </strong>{' '}
              {a.resetModalBody2}
            </p>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {a.typeResetLabel}
              </label>
              <input
                type="text"
                value={resetConfirmText}
                onChange={(e) => setResetConfirmText(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 font-latin uppercase"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setResetRoundTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-sm font-semibold cursor-pointer"
              >
                {a.cancelBtn}
              </button>
              <button
                type="button"
                disabled={resetConfirmText !== 'RESET'}
                onClick={handleResetRound}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-bold cursor-pointer disabled:opacity-40"
              >
                {a.confirmResetBtn}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
