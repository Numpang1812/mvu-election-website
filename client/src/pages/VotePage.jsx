import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  KeyRound,
  CheckCircle2,
  AlertCircle,
  Search,
  Vote,
  Clock,
  CalendarClock,
  Calendar,
  MapPin,
  BookOpen,
  Lock,
  BarChart3,
  Loader2,
  Sparkles,
  Users,
  X,
  Crown,
  Award,
  FileBadge,
} from 'lucide-react';

const EMPTY_R2_SELECTIONS = {
  president: null,
  vice_president: null,
  secretary_general: null,
};
import { fetchElection, verifyVotingCode, submitVote } from '../api/client';
import { useLang } from '../context/LanguageContext';
import TopBar from '../components/TopBar';
import CandidateCard from '../components/CandidateCard';
import ConfirmVoteModal from '../components/ConfirmVoteModal';
import VoteReceipt from '../components/VoteReceipt';
import RulesModal from '../components/RulesModal';
import SponsorStrip from '../components/SponsorStrip';

export default function VotePage() {
  const { lang, t, num } = useLang();
  const [searchParams] = useSearchParams();

  const [election, setElection] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  const [code, setCode] = useState(() => (searchParams.get('code') || '').trim().toUpperCase());
  const [codeStatus, setCodeStatus] = useState(null); // null | 'checking' | 'valid' | 'invalid'
  const [codeReason, setCodeReason] = useState(null);
  const [codeError, setCodeError] = useState('');
  const [voterProfile, setVoterProfile] = useState(null);
  const [voterCandidateId, setVoterCandidateId] = useState(null);

  const [selectedId, setSelectedId] = useState(null);
  const [r2Selections, setR2Selections] = useState(EMPTY_R2_SELECTIONS);
  const [search, setSearch] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [receipt, setReceipt] = useState(null);
  const [rulesOpen, setRulesOpen] = useState(false);

  const codeInputRef = useRef(null);

  const mapErrorCode = useCallback(
    (reason, extra = {}) => {
      switch (reason) {
        case 'CODE_REQUIRED':
          return t.errCodeRequired;
        case 'CANDIDATE_REQUIRED':
          return t.errCandidateRequired;
        case 'SELECTIONS_REQUIRED':
          return t.errSelectionsRequired;
        case 'DUPLICATE_CANDIDATE_SELECTION':
          return t.errDuplicateSelection;
        case 'CANNOT_VOTE_FOR_SELF':
          return t.errCannotVoteSelf;
        case 'CODE_INVALID':
          return t.errCodeInvalid;
        case 'CODE_ALREADY_USED':
          return t.errCodeUsed;
        case 'CODE_WRONG_ROUND':
          if (extra.code_round && extra.active_round) {
            return lang === 'km'
              ? `លេខកូដនេះសម្រាប់ជុំទី${num(extra.code_round)} ប៉ុណ្ណោះ (បច្ចុប្បន្នកំពុងបោះឆ្នោតជុំទី${num(extra.active_round)})។`
              : `This code is for Round ${extra.code_round} only (currently Round ${extra.active_round} is active).`;
          }
          return t.errCodeWrongRound;
        case 'ELECTION_NOT_STARTED':
          return t.errElectionNotStarted;
        case 'ELECTION_WAITING':
          return t.errElectionWaiting;
        case 'ELECTION_CLOSED':
          return t.errElectionClosed;
        default:
          return t.errGeneric;
      }
    },
    [lang, num, t]
  );

  const loadElection = useCallback(async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      const data = await fetchElection();
      setElection((prev) => {
        // Clear selection if round switched while guest had page open
        if (prev && prev.settings.active_round !== data.settings.active_round) {
          setSelectedId(null);
          setR2Selections(EMPTY_R2_SELECTIONS);
          setCodeStatus(null);
          setCodeReason(null);
          setCodeError('');
          setVoterProfile(null);
          setVoterCandidateId(null);
        }
        return data;
      });
      setLoadError(null);
    } catch {
      if (!silent) setLoadError(t.errGeneric);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [t.errGeneric]);

  useEffect(() => {
    loadElection();
    // Auto-sync when admin switches round or opens/closes voting
    const timer = setInterval(() => loadElection(true), 12000);
    return () => clearInterval(timer);
  }, [loadElection]);

  const handleVerifyCode = useCallback(
    async (rawCode = code) => {
      const cleaned = rawCode.trim().toUpperCase().replace(/\s+/g, '');
      if (!cleaned) {
        setCodeStatus('invalid');
        setCodeReason('CODE_REQUIRED');
        setCodeError(t.errCodeRequired);
        return false;
      }
      setCodeStatus('checking');
      setCodeReason(null);
      setCodeError('');
      setVoterProfile(null);
      setVoterCandidateId(null);
      try {
        const res = await verifyVotingCode(cleaned);
        if (res.valid) {
          setCode(cleaned);
          setCodeStatus('valid');
          setCodeReason(null);
          setCodeError('');
          setVoterProfile(
            res.voter_name
              ? { name: res.voter_name, alias: res.voter_alias || '' }
              : null
          );
          const selfId = res.voter_candidate_id != null ? Number(res.voter_candidate_id) : null;
          setVoterCandidateId(selfId);
          if (selfId != null) {
            setR2Selections((prev) => ({
              president: prev.president === selfId ? null : prev.president,
              vice_president: prev.vice_president === selfId ? null : prev.vice_president,
              secretary_general: prev.secretary_general === selfId ? null : prev.secretary_general,
            }));
          }
          return true;
        }
        setCodeStatus('invalid');
        setCodeReason(res.reason || null);
        setCodeError(mapErrorCode(res.reason, res));
        return false;
      } catch (err) {
        setCodeStatus('invalid');
        setCodeReason(err.code || null);
        setCodeError(mapErrorCode(err.code, err.payload));
        return false;
      }
    },
    [code, mapErrorCode, t.errCodeRequired]
  );

  // Auto-verify if ?code=... passed in URL
  const autoCheckedRef = useRef(false);
  useEffect(() => {
    if (election && election.settings.status === 'open' && code && !autoCheckedRef.current) {
      autoCheckedRef.current = true;
      handleVerifyCode(code);
    }
  }, [election, code, handleVerifyCode]);

  const settings = election?.settings;
  const candidates = election?.candidates || [];

  const filteredCandidates = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return candidates;
    return candidates.filter((c) => {
      const numStr = String(c.ballot_number);
      return (
        numStr.includes(q) ||
        c.name_km.toLowerCase().includes(q) ||
        c.name_en.toLowerCase().includes(q) ||
        c.generation_km.toLowerCase().includes(q) ||
        c.generation_en.toLowerCase().includes(q) ||
        c.role_km.toLowerCase().includes(q) ||
        c.role_en.toLowerCase().includes(q)
      );
    });
  }, [candidates, search]);

  const selectedCandidate = useMemo(
    () => candidates.find((c) => c.id === selectedId) || null,
    [candidates, selectedId]
  );

  const isRound2 = settings?.active_round === 2;

  const r2SelectedCandidates = useMemo(() => {
    const byId = new Map(candidates.map((c) => [c.id, c]));
    return {
      president: r2Selections.president ? byId.get(r2Selections.president) || null : null,
      vice_president: r2Selections.vice_president ? byId.get(r2Selections.vice_president) || null : null,
      secretary_general: r2Selections.secretary_general
        ? byId.get(r2Selections.secretary_general) || null
        : null,
    };
  }, [candidates, r2Selections]);

  const r2SelectedCount =
    Number(Boolean(r2SelectedCandidates.president)) +
    Number(Boolean(r2SelectedCandidates.vice_president)) +
    Number(Boolean(r2SelectedCandidates.secretary_general));

  const isSelectionComplete = isRound2 ? r2SelectedCount === 3 : Boolean(selectedCandidate);

  const handleToggleR2Role = useCallback(
    (candidateId, roleKey) => {
      if (voterCandidateId != null && voterCandidateId === candidateId) return;
      setR2Selections((prev) => {
        if (prev[roleKey] === candidateId) {
          return { ...prev, [roleKey]: null };
        }
        return {
          president: roleKey === 'president' ? candidateId : prev.president === candidateId ? null : prev.president,
          vice_president:
            roleKey === 'vice_president'
              ? candidateId
              : prev.vice_president === candidateId
              ? null
              : prev.vice_president,
          secretary_general:
            roleKey === 'secretary_general'
              ? candidateId
              : prev.secretary_general === candidateId
              ? null
              : prev.secretary_general,
        };
      });
    },
    [voterCandidateId]
  );

  const getAssignedRoleForCandidate = (candidateId) => {
    if (r2Selections.president === candidateId) return 'president';
    if (r2Selections.vice_president === candidateId) return 'vice_president';
    if (r2Selections.secretary_general === candidateId) return 'secretary_general';
    return null;
  };

  const handleOpenConfirm = async () => {
    setSubmitError('');
    if (!code.trim()) {
      setCodeStatus('invalid');
      setCodeReason('CODE_REQUIRED');
      setCodeError(t.errCodeRequired);
      codeInputRef.current?.focus();
      codeInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (!isSelectionComplete) {
      return;
    }
    // Verify code before opening modal if not yet verified
    if (codeStatus !== 'valid') {
      const ok = await handleVerifyCode(code);
      if (!ok) {
        codeInputRef.current?.focus();
        codeInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
    }
    setConfirmOpen(true);
  };

  const handleConfirmVote = async () => {
    if (!isSelectionComplete) return;
    setSubmitting(true);
    setSubmitError('');
    try {
      const res = isRound2
        ? await submitVote(code, {
            president: r2Selections.president,
            vice_president: r2Selections.vice_president,
            secretary_general: r2Selections.secretary_general,
          })
        : await submitVote(code, selectedCandidate.id);
      if (navigator.vibrate) {
        navigator.vibrate(15);
      }
      setConfirmOpen(false);
      setReceipt(res);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      const msg = mapErrorCode(err.code, err.payload);
      setSubmitError(msg);
      if (err.code?.startsWith('CODE_')) {
        setCodeStatus('invalid');
        setCodeReason(err.code);
        setCodeError(msg);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetForNextVoter = () => {
    setReceipt(null);
    setCode('');
    setCodeStatus(null);
    setCodeReason(null);
    setCodeError('');
    setVoterProfile(null);
    setVoterCandidateId(null);
    setSelectedId(null);
    setR2Selections(EMPTY_R2_SELECTIONS);
    setSearch('');
    setSubmitError('');
    loadElection(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      <TopBar settings={settings} onOpenRules={() => setRulesOpen(true)} />

      <main className="flex-1">
        {loading ? (
          <div className="max-w-5xl mx-auto px-4 py-20 flex flex-col items-center justify-center text-slate-500">
            <Loader2 className="w-8 h-8 animate-spin text-blue-700" />
            <p className="mt-3 text-sm font-medium">
              {lang === 'km' ? 'កំពុងផ្ទុកទំព័របោះឆ្នោត...' : 'Loading ballot...'}
            </p>
          </div>
        ) : loadError ? (
          <div className="max-w-lg mx-auto px-4 py-16 text-center">
            <div className="bg-white rounded-2xl border border-rose-200 p-6 shadow-sm">
              <AlertCircle className="w-10 h-10 text-rose-600 mx-auto" />
              <p className="mt-3 text-slate-800 font-semibold">{loadError}</p>
              <button
                type="button"
                onClick={() => loadElection()}
                className="mt-4 px-5 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold cursor-pointer"
              >
                {lang === 'km' ? 'ព្យាយាមម្តងទៀត' : 'Try Again'}
              </button>
            </div>
          </div>
        ) : receipt ? (
          <VoteReceipt receipt={receipt} onResetForNextVoter={handleResetForNextVoter} />
        ) : settings?.status === 'not_started' ? (
          <section className="max-w-xl mx-auto px-4 py-12 sm:py-16">
            <div className="bg-white rounded-3xl border border-slate-200 shadow-lg overflow-hidden">
              <div className="h-1.5 w-full bg-gradient-to-r from-blue-800 via-amber-400 to-blue-800" />
              <div className="p-7 sm:p-9 text-center">
                <div className="w-16 h-16 mx-auto rounded-2xl bg-blue-50 border border-blue-200 flex items-center justify-center shadow-xs">
                  <CalendarClock className="w-8 h-8 text-blue-700" />
                </div>
                <span className="mt-4 inline-block px-3.5 py-1 rounded-full text-xs font-bold bg-sky-50 text-sky-900 border border-sky-200">
                  {t.preElectionBadge}
                </span>
                <h2 className="mt-3.5 text-2xl sm:text-3xl font-bold text-slate-900">
                  {t.notStartedTitle}
                </h2>
                <p className="mt-3 text-sm sm:text-base text-slate-600 leading-relaxed">
                  {t.notStartedDesc}
                </p>

                <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-left text-xs text-slate-700">
                  <div className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200/80">
                    <Calendar className="w-4 h-4 text-amber-600 shrink-0" />
                    <span className="font-semibold">
                      {lang === 'km' ? settings.event_date_km : settings.event_date_en}
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200/80">
                    <MapPin className="w-4 h-4 text-amber-600 shrink-0" />
                    <span className="font-semibold">
                      {lang === 'km' ? settings.venue_km : settings.venue_en}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setRulesOpen(true)}
                  className="mt-6 inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold shadow-xs transition-colors duration-200 cursor-pointer"
                >
                  <BookOpen className="w-4 h-4 text-amber-300" />
                  <span>{t.viewRulesWhileWaitingBtn}</span>
                </button>
              </div>
            </div>
          </section>
        ) : settings?.status === 'waiting' ? (
          <section className="max-w-xl mx-auto px-4 py-14 sm:py-20">
            <div className="bg-white rounded-3xl border border-slate-200 shadow-md p-8 text-center">
              <div className="w-16 h-16 mx-auto rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center">
                <Clock className="w-8 h-8 text-amber-600" />
              </div>
              <span className="mt-4 inline-block px-3 py-1 rounded-full text-xs font-bold bg-blue-50 text-blue-800 border border-blue-200">
                {settings.active_round === 1 ? t.round1Badge : t.round2Badge}
              </span>
              <h2 className="mt-3 text-2xl font-bold text-slate-900">{t.waitingTitle}</h2>
              <p className="mt-2.5 text-sm sm:text-base text-slate-600 leading-relaxed">
                {t.waitingDesc}
              </p>
            </div>
          </section>
        ) : settings?.status === 'closed' ? (
          <section className="max-w-xl mx-auto px-4 py-14 sm:py-20">
            <div className="bg-white rounded-3xl border border-slate-200 shadow-md p-8 text-center">
              <div className="w-16 h-16 mx-auto rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center">
                <Lock className="w-8 h-8 text-slate-700" />
              </div>
              <span className="mt-4 inline-block px-3 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-700">
                {settings.active_round === 1 ? t.round1Badge : t.round2Badge}
              </span>
              <h2 className="mt-3 text-2xl font-bold text-slate-900">{t.closedTitle}</h2>
              <p className="mt-2.5 text-sm sm:text-base text-slate-600 leading-relaxed">
                {t.closedDesc}
              </p>
              <Link
                to="/results"
                className="mt-6 inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-semibold text-sm shadow-sm transition-colors"
              >
                <BarChart3 className="w-4 h-4" />
                <span>{t.viewLiveResultsBtn}</span>
              </Link>
            </div>
          </section>
        ) : (
          <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
            {/* Active Round Context Card */}
            <section className="rounded-2xl bg-white border border-slate-200/90 shadow-xs p-5 sm:p-6">
              <h2 className="text-base sm:text-lg font-bold text-blue-950">
                {settings.active_round === 1 ? t.round1Heading : t.round2Heading}
              </h2>
              <p className="mt-1.5 text-xs sm:text-sm text-slate-600 leading-relaxed">
                {settings.active_round === 1 ? t.round1Desc : t.round2Desc}
              </p>
            </section>

            {/* STEP 1: Unique Voting Code Input */}
            <section className="rounded-2xl bg-white border-2 border-blue-200/80 shadow-sm p-5 sm:p-6 relative overflow-hidden">
              <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-blue-700 via-blue-500 to-amber-400" />

              <div className="flex items-center gap-2 mb-3">
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-100 text-blue-900">
                  {t.step1Label}
                </span>
                <label
                  htmlFor="voting-code-input"
                  className="text-sm sm:text-base font-bold text-slate-900"
                >
                  {t.codeLabel}
                </label>
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5">
                <div className="relative flex-1">
                  <KeyRound className="w-5 h-5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    ref={codeInputRef}
                    id="voting-code-input"
                    type="text"
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    value={code}
                    onChange={(e) => {
                      setCode(e.target.value.toUpperCase());
                      if (codeStatus) {
                        setCodeStatus(null);
                        setCodeReason(null);
                        setCodeError('');
                        setVoterProfile(null);
                        setVoterCandidateId(null);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleVerifyCode();
                      }
                    }}
                    placeholder={t.codePlaceholder}
                    className={`w-full pl-11 pr-10 py-3.5 rounded-xl border-2 text-base sm:text-lg bg-slate-50 focus:bg-white transition-colors focus:outline-none focus:ring-2 focus:ring-offset-1 placeholder:font-normal placeholder:tracking-normal placeholder:normal-case placeholder:text-slate-400 ${
                      lang === 'km' ? 'placeholder:font-khmer' : 'placeholder:font-latin'
                    } ${
                      code ? 'font-latin font-bold tracking-widest uppercase' : 'font-normal tracking-normal'
                    } ${
                      codeStatus === 'valid'
                        ? 'border-emerald-500 text-emerald-950 focus:ring-emerald-500'
                        : codeStatus === 'invalid' && codeReason === 'CODE_ALREADY_USED'
                        ? 'border-amber-400 text-amber-950 focus:ring-amber-500'
                        : codeStatus === 'invalid'
                        ? 'border-rose-400 text-rose-950 focus:ring-rose-500'
                        : 'border-slate-300 text-slate-900 focus:border-blue-600 focus:ring-blue-600'
                    }`}
                  />
                  {code && (
                    <button
                      type="button"
                      onClick={() => {
                        setCode('');
                        setCodeStatus(null);
                        setCodeReason(null);
                        setCodeError('');
                        setVoterProfile(null);
                        setVoterCandidateId(null);
                        codeInputRef.current?.focus();
                      }}
                      className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-400 hover:text-slate-700 cursor-pointer"
                      aria-label="Clear code"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => handleVerifyCode()}
                  disabled={codeStatus === 'checking'}
                  className="px-6 py-3.5 rounded-xl bg-slate-900 hover:bg-blue-900 text-white font-semibold text-sm sm:text-base transition-colors duration-200 inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer disabled:opacity-60"
                >
                  {codeStatus === 'checking' ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{t.verifying}</span>
                    </>
                  ) : (
                    <span>{t.verifyBtn}</span>
                  )}
                </button>
              </div>

              {/* Verification feedback */}
              {codeStatus === 'valid' &&
                (voterProfile ? (
                  <div
                    role="status"
                    className="mt-3.5 rounded-2xl border border-emerald-300 bg-gradient-to-r from-emerald-50 via-amber-50/60 to-emerald-50 px-4 py-3.5 shadow-xs"
                  >
                    <div className="flex items-start gap-3">
                      <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-400/25 border border-amber-400/50 text-amber-700">
                        <Sparkles className="h-4 w-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm sm:text-base font-extrabold text-slate-900 leading-snug break-words">
                          {t.welcomePrefix}{' '}
                          <span className="text-blue-900">
                            {lang === 'en' && voterProfile.alias
                              ? voterProfile.alias
                              : voterProfile.name}
                          </span>
                          !
                        </p>
                        <p className="mt-0.5 flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-emerald-800">
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                          <span>{isRound2 ? t.codeVerifiedRound2 : t.codeVerified}</span>
                        </p>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div
                    role="status"
                    className="mt-3 flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs sm:text-sm font-semibold text-emerald-900"
                  >
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>{isRound2 ? t.codeVerifiedRound2 : t.codeVerified}</span>
                  </div>
                ))}

              {codeStatus === 'invalid' && codeError && (
                <div
                  role="alert"
                  className={`mt-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-3.5 py-3 rounded-xl border text-xs sm:text-sm font-semibold ${
                    codeReason === 'CODE_ALREADY_USED'
                      ? 'bg-amber-50 border-amber-300 text-amber-950'
                      : 'bg-rose-50 border-rose-200 text-rose-900'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <AlertCircle
                      className={`w-4 h-4 shrink-0 ${
                        codeReason === 'CODE_ALREADY_USED' ? 'text-amber-600' : 'text-rose-600'
                      }`}
                    />
                    <span>{codeError}</span>
                  </div>
                  {codeReason === 'CODE_ALREADY_USED' && (
                    <Link
                      to="/results"
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-bold shadow-xs transition-colors shrink-0"
                    >
                      <BarChart3 className="w-4 h-4" />
                      <span>{t.viewLiveResultsBtn}</span>
                    </Link>
                  )}
                </div>
              )}

              {!codeStatus && (
                <p className="mt-2.5 text-xs text-slate-500">{t.codeHelper}</p>
              )}
            </section>

            {/* STEP 2: Candidate Ballot Grid */}
            <section aria-labelledby="candidates-section-title" className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-100 text-blue-900">
                    {t.step2Label}
                  </span>
                  <h2
                    id="candidates-section-title"
                    className="text-base sm:text-lg font-bold text-slate-900"
                  >
                    {settings.active_round === 1
                      ? t.candidatesTitle
                      : t.candidatesRound2Title}
                  </h2>
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-200/80 text-slate-700">
                    <Users className="w-3.5 h-3.5" />
                    {num(candidates.length)} {t.peopleUnit}
                  </span>
                </div>

                {/* Quick search input */}
                <div className="relative w-full sm:w-72">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <label htmlFor="candidate-search" className="sr-only">
                    {t.searchPlaceholder}
                  </label>
                  <input
                    id="candidate-search"
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={t.searchPlaceholder}
                    className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20"
                  />
                </div>
              </div>

              {/* Round 2: 3-Slot Leadership Role Selection Summary */}
              {isRound2 && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {[
                    {
                      key: 'president',
                      label: t.rolePresident,
                      cand: r2SelectedCandidates.president,
                      Icon: Crown,
                      filledCls: 'border-amber-400 bg-amber-50/70',
                      badgeCls: 'bg-amber-400 text-slate-950',
                    },
                    {
                      key: 'vice_president',
                      label: t.roleVicePresident,
                      cand: r2SelectedCandidates.vice_president,
                      Icon: Award,
                      filledCls: 'border-blue-500 bg-blue-50/70',
                      badgeCls: 'bg-blue-700 text-white',
                    },
                    {
                      key: 'secretary_general',
                      label: t.roleSecretaryGeneral,
                      cand: r2SelectedCandidates.secretary_general,
                      Icon: FileBadge,
                      filledCls: 'border-emerald-500 bg-emerald-50/70',
                      badgeCls: 'bg-emerald-600 text-white',
                    },
                  ].map(({ key, label, cand, Icon, filledCls, badgeCls }) => (
                    <div
                      key={key}
                      className={`rounded-2xl border-2 p-3.5 transition-colors ${
                        cand ? filledCls : 'border-dashed border-slate-300 bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-extrabold ${badgeCls}`}
                        >
                          <Icon className="w-3.5 h-3.5 shrink-0" />
                          <span>{label}</span>
                        </span>
                        {cand && (
                          <button
                            type="button"
                            onClick={() => setR2Selections((prev) => ({ ...prev, [key]: null }))}
                            className="p-1 rounded-md text-slate-400 hover:text-slate-700 cursor-pointer"
                            aria-label={t.closeBtn}
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      <p
                        className={`mt-2 text-sm font-bold truncate ${
                          cand ? 'text-slate-900' : 'text-slate-400 font-medium'
                        }`}
                      >
                        {cand
                          ? `#${lang === 'km' ? num(cand.ballot_number) : String(cand.ballot_number).padStart(2, '0')} ${
                              lang === 'km' ? cand.name_km : cand.name_en
                            }`
                          : t.r2SlotEmpty}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {filteredCandidates.length === 0 ? (
                <div className="rounded-2xl bg-white border border-slate-200 p-10 text-center text-sm text-slate-500">
                  {t.noSearchMatch}
                </div>
              ) : (
                <div
                  role={isRound2 ? 'group' : 'radiogroup'}
                  aria-labelledby="candidates-section-title"
                  className="grid grid-cols-1 md:grid-cols-2 gap-5"
                >
                  {filteredCandidates.map((cand) => (
                    <CandidateCard
                      key={cand.id}
                      candidate={cand}
                      round={isRound2 ? 2 : 1}
                      selected={!isRound2 && selectedId === cand.id}
                      assignedRole={isRound2 ? getAssignedRoleForCandidate(cand.id) : null}
                      isSelfCandidate={isRound2 && voterCandidateId != null && voterCandidateId === cand.id}
                      disabled={false}
                      onSelect={setSelectedId}
                      onToggleRole={handleToggleR2Role}
                    />
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </main>

      <SponsorStrip />

      {/* Sticky Bottom Cast Vote Bar (visible when ballot is open and no receipt yet) */}
      {!loading && !receipt && settings?.status === 'open' && (
        <div className="fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 shadow-[0_-8px_24px_rgba(15,23,42,0.08)]">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              {isRound2 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-bold text-slate-700 mr-1 tabular-nums">
                    {num(r2SelectedCount)}/{num(3)} {t.r2RolesPickedSuffix}
                  </span>
                  {[
                    { key: 'president', label: t.rolePresident, picked: Boolean(r2SelectedCandidates.president) },
                    { key: 'vice_president', label: t.roleVicePresident, picked: Boolean(r2SelectedCandidates.vice_president) },
                    { key: 'secretary_general', label: t.roleSecretaryGeneral, picked: Boolean(r2SelectedCandidates.secretary_general) },
                  ].map((item) => (
                    <span
                      key={item.key}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                        item.picked
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                          : 'bg-slate-100 border-slate-200 text-slate-500'
                      }`}
                    >
                      {item.picked && <CheckCircle2 className="w-3 h-3 text-emerald-600" />}
                      <span>{item.label}</span>
                    </span>
                  ))}
                </div>
              ) : selectedCandidate ? (
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="shrink-0 px-2 py-0.5 rounded-md bg-blue-800 text-amber-200 font-latin font-bold text-xs">
                    #{String(selectedCandidate.ballot_number).padStart(2, '0')}
                  </span>
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium text-slate-500 leading-none">
                      {t.selectedCandidateBar}
                    </p>
                    <p className="text-sm sm:text-base font-bold text-slate-900 truncate mt-0.5">
                      {lang === 'km' ? selectedCandidate.name_km : selectedCandidate.name_en}
                    </p>
                  </div>
                </div>
              ) : (
                <p className="text-xs sm:text-sm font-medium text-slate-500">
                  {!code.trim() ? t.pleaseEnterCode : t.pleasePickCandidate}
                </p>
              )}
            </div>

            <button
              type="button"
              disabled={!isSelectionComplete}
              onClick={handleOpenConfirm}
              className={`inline-flex items-center justify-center gap-2 px-6 sm:px-8 py-3 rounded-xl font-bold text-sm sm:text-base shadow-md transition-all duration-200 shrink-0 ${
                isSelectionComplete
                  ? 'bg-blue-700 hover:bg-blue-800 text-white cursor-pointer ring-2 ring-amber-400/50'
                  : 'bg-slate-200 text-slate-500 cursor-not-allowed shadow-none'
              }`}
            >
              <Vote className="w-5 h-5" />
              <span>{t.castVoteBtn}</span>
            </button>
          </div>
        </div>
      )}

      {/* Confirmation Modal */}
      <ConfirmVoteModal
        candidate={confirmOpen && !isRound2 ? selectedCandidate : null}
        selections={confirmOpen && isRound2 ? r2SelectedCandidates : null}
        round={settings?.active_round ?? 1}
        submitting={submitting}
        errorMsg={submitError}
        codeAlreadyUsed={codeReason === 'CODE_ALREADY_USED'}
        onCancel={() => {
          if (!submitting) {
            setConfirmOpen(false);
            setSubmitError('');
          }
        }}
        onConfirm={handleConfirmVote}
      />

      {/* Official Rules Modal */}
      <RulesModal open={rulesOpen} onClose={() => setRulesOpen(false)} />
    </div>
  );
}
