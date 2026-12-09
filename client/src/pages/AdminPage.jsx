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
} from 'lucide-react';
import { verifyAdminPasscode, adminRequest } from '../api/client';
import { useLang } from '../context/LanguageContext';
import CandidateAvatar from '../components/CandidateAvatar';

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
  const escaped = rows
    .map((r) =>
      r
        .map((cell) => {
          const s = String(cell ?? '');
          return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
        })
        .join(',')
    )
    .join('\n');
  const blob = new Blob(['\uFEFF' + escaped], { type: 'text/csv;charset=utf-8;' });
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
  in_round_2: false,
};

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

  // Candidate modal state
  const [candModalOpen, setCandModalOpen] = useState(false);
  const [editingCand, setEditingCand] = useState(null);
  const [candForm, setCandForm] = useState(EMPTY_FORM);
  const [savingCand, setSavingCand] = useState(false);

  // Code generator state
  const [codeRoundTab, setCodeRoundTab] = useState(1);
  const [codeFilter, setCodeFilter] = useState('all'); // all | unused | used
  const [genCount, setGenCount] = useState(20);
  const [genPrefix, setGenPrefix] = useState('MVU1');
  const [genLabel, setGenLabel] = useState('');
  const [generating, setGenerating] = useState(false);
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

  const handleAdvanceRound2 = async () => {
    if (!window.confirm(a.promoteConfirm)) return;

    try {
      const res = await adminRequest('/advance-round-2', passcode, {
        method: 'POST',
        body: JSON.stringify({ generate_codes: true, open_immediately: false }),
      });
      await fetchAll();
      setCodeRoundTab(2);
      setGenPrefix('MVU2');
      showToast(`${a.toastPromotedPrefix} ${num(res.promoted_count)} ${a.toastPromotedSuffix}`);
    } catch (err) {
      showToast(
        err.code === 'NO_ROUND1_WINNERS' ? a.toastNoR1Winners : a.toastAdvanceFail,
        'error'
      );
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
  const handleGenerateCodes = async (e) => {
    e.preventDefault();
    setGenerating(true);
    try {
      const res = await adminRequest('/codes/generate', passcode, {
        method: 'POST',
        body: JSON.stringify({
          round: codeRoundTab,
          count: Number(genCount),
          prefix: genPrefix,
          label: genLabel,
        }),
      });
      await fetchAll();
      showToast(
        `${a.toastGenSuccessPrefix} ${num(res.count)} ${a.codesUnit} ${a.toastGenSuccessMid}${num(codeRoundTab)}`
      );
    } catch {
      showToast(a.toastGenFail, 'error');
    } finally {
      setGenerating(false);
    }
  };

  const handleDeleteCode = async (id) => {
    try {
      await adminRequest(`/codes/${id}`, passcode, { method: 'DELETE' });
      await fetchAll();
    } catch {
      showToast(a.toastDelUsedCodeFail, 'error');
    }
  };

  const filteredCodes = useMemo(() => {
    return codes.filter((c) => {
      if (c.round !== codeRoundTab) return false;
      if (codeFilter === 'unused' && c.is_used) return false;
      if (codeFilter === 'used' && !c.is_used) return false;
      return true;
    });
  }, [codes, codeRoundTab, codeFilter]);

  const unusedCodesCurrentRound = useMemo(
    () => codes.filter((c) => c.round === codeRoundTab && !c.is_used),
    [codes, codeRoundTab]
  );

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
    const baseUrl = window.location.origin;
    const rows = [
      ['Code', 'Round', 'Status', 'Label', 'Direct Voting Link', 'Used At'],
      ...filteredCodes.map((c) => [
        c.code,
        `Round ${c.round}`,
        c.is_used ? 'Used' : 'Unused',
        c.label,
        `${baseUrl}/?code=${c.code}`,
        c.used_at || '',
      ]),
    ];
    downloadCsv(`mvuac-codes-round${codeRoundTab}.csv`, rows);
  };

  const handleExportResultsCsv = (roundNum) => {
    const rData = roundNum === 1 ? overview?.round1 : overview?.round2;
    if (!rData) return;
    const rows = [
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
  const r1Qualified = overview?.round1?.candidates?.filter((c) => c.qualified) || [];

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      {/* Screen UI (hidden when printing voting slips) */}
      <div className="no-print">
        {/* Top Admin Header */}
        <header className="bg-ceremonial-navy text-white shadow-md">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <img
                src="/assets/logos/mvuac.png"
                alt="MVUAC"
                className="w-10 h-10 rounded-full bg-white p-0.5 ring-2 ring-amber-400/80"
              />
              <div>
                <div className="flex items-center gap-2">
                  <Shield className="w-4 h-4 text-amber-300" />
                  <h1 className="text-base sm:text-lg font-bold">{a.headerTitle}</h1>
                </div>
                <div className="flex items-center gap-2 text-xs text-blue-200">
                  <Database className="w-3 h-3" />
                  <span>{overview?.db_mode === 'turso' ? a.dbTurso : a.dbLocal}</span>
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
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Live Switchboard */}
              <div className="lg:col-span-2 space-y-6">
                <section className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 sm:p-6 space-y-5">
                  <h2 className="text-base font-bold text-slate-900">{a.switchboardTitle}</h2>

                  {/* Status selector */}
                  <div>
                    <p className={`text-xs font-semibold text-slate-500 mb-2 ${labelTrackingCls}`}>
                      {a.ballotStatusLabel}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {[
                        {
                          val: 'waiting',
                          label: a.statusWaitingTitle,
                          desc: a.statusWaitingDesc,
                          activeCls: 'border-amber-500 bg-amber-50 text-amber-950',
                        },
                        {
                          val: 'open',
                          label: a.statusOpenTitle,
                          desc: a.statusOpenDesc,
                          activeCls: 'border-emerald-600 bg-emerald-50 text-emerald-950',
                        },
                        {
                          val: 'closed',
                          label: a.statusClosedTitle,
                          desc: a.statusClosedDesc,
                          activeCls: 'border-rose-600 bg-rose-50 text-rose-950',
                        },
                      ].map((opt) => (
                        <button
                          key={opt.val}
                          type="button"
                          disabled={savingSettings}
                          onClick={() => updateSettingsQuick({ status: opt.val })}
                          className={`p-3.5 rounded-xl border-2 text-left transition-colors cursor-pointer ${
                            s.status === opt.val
                              ? opt.activeCls
                              : 'border-slate-200 hover:border-slate-300 bg-white'
                          }`}
                        >
                          <p className="font-bold text-sm">{opt.label}</p>
                          <p className="text-xs text-slate-500 mt-0.5">{opt.desc}</p>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Round selector */}
                  <div>
                    <p className={`text-xs font-semibold text-slate-500 mb-2 ${labelTrackingCls}`}>
                      {a.activeRoundLabel}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <button
                        type="button"
                        disabled={savingSettings}
                        onClick={() => updateSettingsQuick({ active_round: 1 })}
                        className={`p-4 rounded-xl border-2 text-left transition-colors cursor-pointer ${
                          s.active_round === 1
                            ? 'border-blue-700 bg-blue-50 text-blue-950'
                            : 'border-slate-200 hover:border-slate-300 bg-white'
                        }`}
                      >
                        <p className="font-bold text-sm">{a.round1Title}</p>
                        <p className="text-xs text-slate-600 mt-1">
                          {a.votesCastLabel}{' '}
                          <strong>{num(overview.round1.total_votes)}</strong> •{' '}
                          {a.codesUsedLabel}{' '}
                          {num(overview.code_stats[1].used)}/{num(overview.code_stats[1].total)}
                        </p>
                      </button>

                      <button
                        type="button"
                        disabled={savingSettings}
                        onClick={() => updateSettingsQuick({ active_round: 2 })}
                        className={`p-4 rounded-xl border-2 text-left transition-colors cursor-pointer ${
                          s.active_round === 2
                            ? 'border-amber-500 bg-amber-50 text-amber-950'
                            : 'border-slate-200 hover:border-slate-300 bg-white'
                        }`}
                      >
                        <p className="font-bold text-sm">{a.round2Title}</p>
                        <p className="text-xs text-slate-600 mt-1">
                          {a.votesCastLabel}{' '}
                          <strong>{num(overview.round2.total_votes)}</strong> •{' '}
                          {a.codesUsedLabel}{' '}
                          {num(overview.code_stats[2].used)}/{num(overview.code_stats[2].total)}
                        </p>
                      </button>
                    </div>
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

              {/* Round 1 -> Round 2 Transition Card */}
              <div className="space-y-6">
                <section className="bg-white rounded-2xl border-2 border-amber-300 shadow-xs p-5 space-y-4">
                  <div className="flex items-center gap-2 text-amber-900">
                    <ArrowRightCircle className="w-5 h-5 text-amber-600" />
                    <h2 className="text-base font-bold">{a.advanceTitle}</h2>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {a.advanceDescBefore} <strong>{num(s.seats_count)}</strong> {a.advanceDescMid}
                  </p>

                  {overview.round1.ties?.round1_cutoff && (
                    <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <span>
                        {a.tieCutoffWarn}
                        {num(s.seats_count)}! {a.tieCutoffHint}
                      </span>
                    </div>
                  )}

                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 max-h-56 overflow-y-auto space-y-1.5">
                    <p className={`text-[11px] font-bold text-slate-500 ${labelTrackingCls}`}>
                      {a.qualifiedHeader} ({num(r1Qualified.length)}/{num(s.seats_count)})
                    </p>
                    {r1Qualified.length === 0 ? (
                      <p className="text-xs text-slate-400 py-2">{a.noR1VotesYet}</p>
                    ) : (
                      r1Qualified.map((w, i) => (
                        <div key={w.id} className="flex items-center justify-between text-xs py-1">
                          <span className="font-medium text-slate-800 truncate">
                            {num(i + 1)}. #{num(w.ballot_number)}{' '}
                            {lang === 'km' ? w.name_km : w.name_en}
                          </span>
                          <span className="font-bold text-blue-800 tabular-nums shrink-0 ml-2">
                            {num(w.votes)} {a.votesShort}
                          </span>
                        </div>
                      ))
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={r1Qualified.length === 0}
                    onClick={handleAdvanceRound2}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-sm shadow-sm transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <ArrowRightCircle className="w-4 h-4" />
                    <span>
                      {a.promoteBtnPrefix} {num(r1Qualified.length)} {a.promoteBtnSuffix}
                    </span>
                  </button>
                </section>
              </div>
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
                <button
                  type="button"
                  onClick={openAddCandidate}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>{a.addCandidateBtn}</span>
                </button>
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
                    {overview.candidates.map((c) => (
                      <tr key={c.id} className="hover:bg-slate-50/70">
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
                              <p className="font-bold text-slate-900">
                                {lang === 'km' ? c.name_km : c.name_en}
                              </p>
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
                    ))}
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
                          setGenPrefix(r === 1 ? 'MVU1' : 'MVU2');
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

              {/* Code List */}
              <section className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                  <div className="flex items-center gap-2">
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
                  </div>
                  <span className="text-xs text-slate-500">
                    {a.showingCodesPrefix} {num(filteredCodes.length)} {a.codesUnit}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 p-5 max-h-[540px] overflow-y-auto">
                  {filteredCodes.map((c) => (
                    <div
                      key={c.id}
                      className={`rounded-xl border p-3 flex items-center justify-between gap-2 ${
                        c.is_used
                          ? 'bg-slate-50 border-slate-200 opacity-70'
                          : 'bg-white border-blue-200'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="font-latin font-bold text-sm tracking-wider text-slate-900">
                          {c.code}
                        </p>
                        <div className="flex items-center gap-2 mt-0.5 text-[11px]">
                          <span
                            className={`px-1.5 py-0.5 rounded font-semibold ${
                              c.is_used
                                ? 'bg-slate-200 text-slate-600'
                                : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {c.is_used ? a.statusUsed : a.statusReady}
                          </span>
                          {c.label && <span className="text-slate-500 truncate">{c.label}</span>}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            copyText(`${window.location.origin}/?code=${c.code}`, `link-${c.id}`)
                          }
                          className="px-2 py-1.5 rounded-lg text-[11px] font-semibold bg-slate-100 hover:bg-blue-100 text-slate-700 hover:text-blue-900 cursor-pointer"
                          title={a.copyLinkTitle}
                        >
                          {copiedId === `link-${c.id}` ? a.copiedBtn : a.copyLinkBtn}
                        </button>
                        {!c.is_used && (
                          <button
                            type="button"
                            onClick={() => handleDeleteCode(c.id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                            title={a.deleteCodeTitle}
                            aria-label={a.deleteCodeTitle}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                  {filteredCodes.length === 0 && (
                    <p className="col-span-full text-center py-8 text-sm text-slate-400">
                      {a.noCodesView}
                    </p>
                  )}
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
                            <th className="px-4 py-2.5 text-right">{a.colVotesOnly}</th>
                            <th className="px-4 py-2.5 text-right">%</th>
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
                              <td className="px-4 py-2.5 text-right font-bold tabular-nums">
                                {num(c.votes)}
                              </td>
                              <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">
                                {c.percentage}%
                              </td>
                              <td className="px-4 py-2.5 text-right">
                                {c.qualified ? (
                                  <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800">
                                    {rNum === 1
                                      ? a.badgeQualified
                                      : c.role_awarded === 'president'
                                      ? a.badgePresident
                                      : c.role_awarded === 'vice_president'
                                      ? a.badgeVp
                                      : a.badgeTied}
                                  </span>
                                ) : (
                                  <span className="text-xs text-slate-400">—</span>
                                )}
                              </td>
                            </tr>
                          ))}
                          {rData.candidates.length === 0 && (
                            <tr>
                              <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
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
      <div className="hidden print-only p-4 bg-white text-slate-900">
        <h2 className="text-base font-bold mb-3">
          {a.printTitlePrefix}
          {num(codeRoundTab)} ({num(unusedCodesCurrentRound.length)} {a.printUnusedLabel})
        </h2>
        <div className="grid grid-cols-3 gap-3">
          {unusedCodesCurrentRound.map((c) => (
            <div
              key={c.id}
              className="border border-dashed border-slate-500 rounded-lg p-3 text-center break-inside-avoid"
            >
              <p className="text-[11px] font-bold text-slate-700">
                {a.printSlipHeader}
                {num(codeRoundTab)}
              </p>
              <p className="my-2 text-lg font-latin font-extrabold tracking-widest border border-slate-300 rounded py-1 bg-slate-50">
                {c.code}
              </p>
              <p className="text-[10px] text-slate-500 break-all">{window.location.origin}</p>
            </div>
          ))}
        </div>
      </div>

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
