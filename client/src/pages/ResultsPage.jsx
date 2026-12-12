import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Crown,
  Award,
  FileBadge,
  Users,
  Vote,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  AlertTriangle,
  ArrowLeft,
  Radio,
  RefreshCw,
  CheckCircle2,
  Loader2,
} from 'lucide-react';
import { useLiveResults } from '../api/client';
import { useLang } from '../context/LanguageContext';
import CandidateAvatar from '../components/CandidateAvatar';
import HeaderLogos from '../components/HeaderLogos';
import SponsorStrip from '../components/SponsorStrip';

export default function ResultsPage() {
  const { lang, setLang, t, num } = useLang();
  const [selectedRound, setSelectedRound] = useState(null); // null = follow active round
  const [paused, setPaused] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [clock, setClock] = useState(() => new Date());

  const { data, connected, isRefreshing, secondsToNext, refreshNow } = useLiveResults({
    round: selectedRound,
    paused,
  });

  useEffect(() => {
    const id = setInterval(() => setClock(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const handler = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', handler);
    return () => document.removeEventListener('fullscreenchange', handler);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // ignore fullscreen restrictions
    }
  };

  const settings = data?.settings;
  const displayRound = data?.round ?? 1;
  const seats = settings?.seats_count ?? 11;
  const candidates = data?.candidates || [];
  const maxVotes = Math.max(1, ...candidates.map((c) => c.votes));
  const positions = data?.positions || null;

  const r2Roles = [
    {
      key: 'president',
      title: t.presidentTitle,
      shortTitle: t.rolePresident,
      accent: 'from-amber-500/25 via-amber-400/10 to-slate-900/60 border-amber-400/70',
      badge: 'bg-amber-400 text-slate-950',
      barCls: 'from-amber-400 via-yellow-300 to-amber-500',
      Icon: Crown,
    },
    {
      key: 'vice_president',
      title: t.vicePresidentTitle,
      shortTitle: t.roleVicePresident,
      accent: 'from-sky-500/25 via-blue-500/10 to-slate-900/60 border-sky-400/60',
      badge: 'bg-sky-300 text-slate-950',
      barCls: 'from-sky-400 via-blue-400 to-blue-600',
      Icon: Award,
    },
    {
      key: 'secretary_general',
      title: t.secretaryGeneralTitle,
      shortTitle: t.roleSecretaryGeneral,
      accent: 'from-emerald-500/25 via-teal-500/10 to-slate-900/60 border-emerald-400/60',
      badge: 'bg-emerald-300 text-slate-950',
      barCls: 'from-emerald-400 via-teal-300 to-emerald-500',
      Icon: FileBadge,
    },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-projector-dark text-white">
      {/* Top Gold Trim */}
      <div className="h-1.5 w-full bg-gradient-to-r from-amber-500 via-yellow-300 to-amber-500" />

      {/* Projector Header */}
      <header className="border-b border-white/10 bg-slate-950/50 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <HeaderLogos />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold tracking-wider text-amber-300 uppercase">
                  {t.orgShort}
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold border ${
                    paused
                      ? 'bg-amber-500/20 text-amber-200 border-amber-400/40'
                      : connected
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
                      : 'bg-slate-700/60 text-slate-300 border-slate-500/40'
                  }`}
                >
                  <Radio className={`w-3 h-3 ${!paused && connected ? 'animate-pulse' : ''}`} />
                  {paused ? t.pausedLabel : t.liveLabel}
                </span>
                <button
                  type="button"
                  onClick={refreshNow}
                  disabled={isRefreshing}
                  title={t.refreshNowTitle}
                  aria-label={t.refreshNowTitle}
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-white/10 hover:bg-white/20 text-blue-100 border border-white/15 tabular-nums transition-colors cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3 h-3 text-amber-300 ${isRefreshing ? 'animate-spin' : ''}`} />
                  <span>{paused ? '—' : `${num(secondsToNext)}${t.secUnit}`}</span>
                </button>
              </div>
              <h1 className="text-lg sm:text-2xl font-bold text-white leading-tight mt-0.5">
                {t.resultsTitle}
              </h1>
            </div>
          </div>

          {/* Controls */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Round Tabs */}
            <div className="inline-flex rounded-xl bg-white/10 p-1 border border-white/15">
              <button
                type="button"
                onClick={() => setSelectedRound(1)}
                className={`px-3 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                  displayRound === 1
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-blue-200 hover:text-white'
                }`}
              >
                {t.round1Tab}
              </button>
              <button
                type="button"
                onClick={() => setSelectedRound(2)}
                className={`px-3 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                  displayRound === 2
                    ? 'bg-amber-400 text-slate-950 shadow-sm'
                    : 'text-blue-200 hover:text-white'
                }`}
              >
                {t.round2Tab}
              </button>
            </div>

            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-blue-100 transition-colors cursor-pointer"
              title={paused ? 'Resume live updates' : 'Pause live updates'}
              aria-label={paused ? 'Resume live updates' : 'Pause live updates'}
            >
              {paused ? <Play className="w-4 h-4 text-amber-300" /> : <Pause className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={toggleFullscreen}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-blue-100 transition-colors cursor-pointer"
              title={t.fullscreenBtn}
              aria-label={t.fullscreenBtn}
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>

            <div className="inline-flex rounded-xl bg-white/10 p-0.5 border border-white/15">
              <button
                type="button"
                onClick={() => setLang('km')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                  lang === 'km' ? 'bg-amber-400 text-slate-950' : 'text-blue-200 hover:text-white'
                }`}
              >
                ខ្មែរ
              </button>
              <button
                type="button"
                onClick={() => setLang('en')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold font-latin cursor-pointer ${
                  lang === 'en' ? 'bg-amber-400 text-slate-950' : 'text-blue-200 hover:text-white'
                }`}
              >
                EN
              </button>
            </div>

            <Link
              to="/"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-xs sm:text-sm font-medium text-blue-100 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="hidden sm:inline">{t.backToVoteBtn}</span>
            </Link>
          </div>
        </div>
      </header>

      {/* Main Projector Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {!data ? (
          <div className="py-24 flex flex-col items-center justify-center text-blue-200">
            <Loader2 className="w-9 h-9 animate-spin text-amber-400" />
          </div>
        ) : (
          <>
            {/* KPI Bar */}
            <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
              <div className="rounded-2xl bg-white/8 border border-white/12 p-4 sm:p-5">
                <div className="flex items-center justify-between text-xs text-blue-200/80 font-medium">
                  <span>{t.totalVotes}</span>
                  <Vote className="w-4 h-4 text-amber-300" />
                </div>
                <p className="mt-2 text-3xl sm:text-4xl font-extrabold text-white tabular-nums">
                  {num(data.total_votes)}
                </p>
              </div>

              <div className="rounded-2xl bg-white/8 border border-white/12 p-4 sm:p-5">
                <div className="flex items-center justify-between text-xs text-blue-200/80 font-medium">
                  <span>{t.voterTurnout}</span>
                  <Users className="w-4 h-4 text-sky-300" />
                </div>
                <div className="mt-2 flex items-baseline gap-2">
                  <p className="text-3xl sm:text-4xl font-extrabold text-sky-300 tabular-nums">
                    {data.turnout_percent}%
                  </p>
                  <span className="text-xs text-blue-200/80 tabular-nums">
                    ({num(data.used_codes)}/{num(data.total_codes)})
                  </span>
                </div>
                <div className="mt-2 h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-sky-400 to-amber-300 rounded-full transition-all duration-500"
                    style={{ width: `${Math.min(100, data.turnout_percent)}%` }}
                  />
                </div>
              </div>

              <div className="rounded-2xl bg-white/8 border border-white/12 p-4 sm:p-5">
                <div className="flex items-center justify-between text-xs text-blue-200/80 font-medium">
                  <span>{t.seatsTarget}</span>
                  <Crown className="w-4 h-4 text-amber-300" />
                </div>
                <p className="mt-2 text-lg sm:text-xl font-bold text-amber-300">
                  {displayRound === 1
                    ? `Top ${num(seats)}`
                    : lang === 'km'
                    ? 'ប្រធាន • អនុប្រធាន • អគ្គលេខាធិការ'
                    : 'President • VP • Sec. Gen'}
                </p>
                <p className="mt-0.5 text-xs text-blue-200/75">
                  {displayRound === 1 ? t.round1Badge : t.round2Badge}
                </p>
              </div>

              <div className="rounded-2xl bg-white/8 border border-white/12 p-4 sm:p-5">
                <div className="flex items-center justify-between text-xs text-blue-200/80 font-medium">
                  <span>{lang === 'km' ? 'ស្ថានភាពបច្ចុប្បន្ន' : 'Election Status'}</span>
                  <span className="text-xs font-latin tabular-nums text-blue-200/70">
                    {clock.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                  </span>
                </div>
                <p className="mt-2 text-lg sm:text-xl font-bold text-white">
                  {settings?.status === 'not_started'
                    ? t.statusNotStarted
                    : settings?.status === 'open'
                    ? t.statusOpen
                    : settings?.status === 'waiting'
                    ? t.statusWaiting
                    : t.statusClosed}
                </p>
                <p className="mt-0.5 text-xs text-blue-200/75 truncate">
                  {lang === 'km' ? settings?.venue_km : settings?.venue_en}
                </p>
              </div>
            </section>

            {/* Tie Warnings */}
            {displayRound === 1 && data.ties?.round1_cutoff && (
              <div className="rounded-2xl bg-amber-500/20 border border-amber-400/60 px-5 py-3.5 flex items-center gap-3 text-amber-100 text-sm font-semibold">
                <AlertTriangle className="w-5 h-5 text-amber-300 shrink-0" />
                <span>{t.tieAlertR1}</span>
              </div>
            )}
            {displayRound === 2 &&
              (data.ties?.round2_president ||
                data.ties?.round2_vice_president ||
                data.ties?.round2_secretary_general) && (
                <div className="rounded-2xl bg-amber-500/20 border border-amber-400/60 px-5 py-3.5 flex items-center gap-3 text-amber-100 text-sm font-semibold">
                  <AlertTriangle className="w-5 h-5 text-amber-300 shrink-0" />
                  <span>{t.tieAlertR2}</span>
                </div>
              )}

            {/* Round 2: 3-Role Podium Spotlight + Separate Role Leaderboards */}
            {displayRound === 2 ? (
              candidates.length === 0 ? (
                <section className="rounded-3xl bg-white/6 border border-white/12 p-4 sm:p-6">
                  <p className="py-12 text-center text-blue-200/80 text-sm">
                    {lang === 'km'
                      ? 'មិនទាន់មានបេក្ខភាពជុំទី២ នៅឡើយទេ (សូមរង់ចាំបញ្ចប់ជុំទី១)។'
                      : 'No Round 2 candidates promoted yet. Waiting for Round 1 completion.'}
                  </p>
                </section>
              ) : (
                <>
                  {/* 3-Column Leadership Podium */}
                  <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {r2Roles.map(({ key, title, accent, badge, Icon }) => {
                      const posData = positions?.[key];
                      const leader = posData?.candidates?.[0] || null;
                      const isTie = Boolean(posData?.tie_for_first);
                      return (
                        <div
                          key={key}
                          className={`rounded-3xl bg-gradient-to-br ${accent} border-2 p-5 shadow-xl flex items-center gap-4`}
                        >
                          {leader && leader.votes > 0 && !isTie ? (
                            <CandidateAvatar
                              photoUrl={leader.photo_url}
                              nameKm={leader.name_km}
                              nameEn={leader.name_en}
                              ballotNumber={leader.ballot_number}
                              size="md"
                            />
                          ) : (
                            <div className="w-16 h-16 rounded-2xl bg-white/10 border border-white/20 flex items-center justify-center shrink-0">
                              <Icon className="w-7 h-7 text-amber-300/80" />
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <span
                              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-extrabold ${badge}`}
                            >
                              <Icon className="w-3.5 h-3.5" />
                              {title}
                            </span>
                            <h2 className="mt-2 text-lg sm:text-xl font-bold text-white truncate">
                              {isTie
                                ? lang === 'km'
                                  ? 'សំឡេងស្មើគ្នា (លេខ១)'
                                  : 'Tied for #1'
                                : leader && leader.votes > 0
                                ? lang === 'km'
                                  ? leader.name_km
                                  : leader.name_en
                                : '—'}
                            </h2>
                            <div className="mt-1.5 flex items-baseline gap-2.5">
                              <span className="text-2xl sm:text-3xl font-extrabold text-amber-300 tabular-nums">
                                {num(leader?.votes ?? 0)}
                              </span>
                              <span className="text-xs sm:text-sm text-blue-100/80">
                                {t.votesUnit} ({leader?.percentage ?? 0}%)
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </section>

                  {/* 3 Separate Role Leaderboards */}
                  <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                    {r2Roles.map(({ key, shortTitle, badge, barCls, Icon }) => {
                      const posData = positions?.[key];
                      const posCandidates = posData?.candidates || [];
                      const posMax = Math.max(1, ...posCandidates.map((c) => c.votes));
                      return (
                        <div
                          key={key}
                          className="rounded-3xl bg-white/6 border border-white/12 p-4 sm:p-5 space-y-3"
                        >
                          <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
                            <span
                              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-extrabold ${badge}`}
                            >
                              <Icon className="w-3.5 h-3.5" />
                              {shortTitle}
                            </span>
                            <span className="text-xs text-blue-200/80 tabular-nums">
                              {num(posData?.total_votes ?? 0)} {t.votesUnit}
                            </span>
                          </div>

                          <div className="space-y-2.5">
                            {posCandidates.map((cand, idx) => {
                              const barPct =
                                cand.votes > 0 ? Math.max(5, (cand.votes / posMax) * 100) : 0;
                              const isLeader = cand.elected || cand.tied_for_first;
                              return (
                                <div
                                  key={`${key}-${cand.id}`}
                                  className={`rounded-2xl p-3 border transition-all duration-300 ${
                                    isLeader
                                      ? 'bg-blue-950/75 border-amber-400/50 shadow-sm'
                                      : 'bg-slate-950/45 border-white/10 opacity-85'
                                  }`}
                                >
                                  <div className="flex items-center gap-2.5">
                                    <div
                                      className={`w-7 h-7 rounded-lg flex items-center justify-center font-latin font-extrabold text-xs shrink-0 tabular-nums ${
                                        cand.votes === 0
                                          ? 'bg-white/10 text-slate-400'
                                          : isLeader
                                          ? badge
                                          : 'bg-white/10 text-blue-200'
                                      }`}
                                    >
                                      {idx + 1}
                                    </div>
                                    <CandidateAvatar
                                      photoUrl={cand.photo_url}
                                      nameKm={cand.name_km}
                                      nameEn={cand.name_en}
                                      ballotNumber={cand.ballot_number}
                                      size="sm"
                                    />
                                    <div className="flex-1 min-w-0">
                                      <div className="flex items-center justify-between gap-2">
                                        <p className="text-xs sm:text-sm font-bold text-white truncate">
                                          <span className="text-amber-300/90 font-latin mr-1">
                                            #{String(cand.ballot_number).padStart(2, '0')}
                                          </span>
                                          {lang === 'km' ? cand.name_km : cand.name_en}
                                        </p>
                                        <span className="text-sm sm:text-base font-extrabold text-amber-300 tabular-nums shrink-0">
                                          {num(cand.votes)}
                                        </span>
                                      </div>
                                      <div className="mt-1.5 h-2 w-full rounded-full bg-white/10 overflow-hidden">
                                        <div
                                          className={`h-full rounded-full bg-gradient-to-r transition-all duration-500 ${
                                            isLeader ? barCls : 'from-slate-500/70 to-slate-400/70'
                                          }`}
                                          style={{ width: `${barPct}%` }}
                                        />
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </section>
                </>
              )
            ) : (
            /* Round 1 Main Live Ranking Bars */
            <section className="rounded-3xl bg-white/6 border border-white/12 p-4 sm:p-6 space-y-3">
              {candidates.length === 0 ? (
                <p className="py-12 text-center text-blue-200/80 text-sm">{t.noVotesYet}</p>
              ) : (
                candidates.map((cand, idx) => {
                  const barPct = cand.votes > 0 ? Math.max(4, (cand.votes / maxVotes) * 100) : 0;
                  const showCutoffAfter =
                    displayRound === 1 && idx === seats - 1 && candidates.length > seats;
                  const isTop = cand.qualified;

                  return (
                    <div key={cand.id}>
                      <div
                        className={`rounded-2xl p-3.5 sm:p-4 border transition-all duration-300 ${
                          isTop
                            ? 'bg-blue-950/75 border-amber-400/45 shadow-md'
                            : 'bg-slate-950/45 border-white/10 opacity-85'
                        }`}
                      >
                        <div className="flex items-center gap-3 sm:gap-4">
                          {/* Rank Number */}
                          <div
                            className={`w-10 h-10 sm:w-11 sm:h-11 rounded-xl flex items-center justify-center font-latin font-extrabold text-base sm:text-lg shrink-0 tabular-nums ${
                              cand.votes === 0
                                ? 'bg-white/10 text-slate-400'
                                : idx === 0
                                ? 'bg-amber-400 text-slate-950 shadow-md'
                                : idx === 1
                                ? 'bg-sky-300 text-slate-950'
                                : isTop
                                ? 'bg-blue-600/80 text-white border border-amber-300/40'
                                : 'bg-white/10 text-blue-200'
                            }`}
                          >
                            {idx + 1}
                          </div>

                          <CandidateAvatar
                            photoUrl={cand.photo_url}
                            nameKm={cand.name_km}
                            nameEn={cand.name_en}
                            ballotNumber={cand.ballot_number}
                            size="sm"
                          />

                          {/* Name + Bar */}
                          <div className="flex-1 min-w-0">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="text-xs font-latin font-bold text-amber-300/90 shrink-0">
                                  #{String(cand.ballot_number).padStart(2, '0')}
                                </span>
                                <h3 className="text-sm sm:text-lg font-bold text-white truncate">
                                  {lang === 'km' ? cand.name_km : cand.name_en}
                                </h3>
                                {isTop && displayRound === 1 && (
                                  <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/40">
                                    <CheckCircle2 className="w-3 h-3" />
                                    {t.qualifiedBadge}
                                  </span>
                                )}
                              </div>

                              <div className="flex items-baseline gap-2 shrink-0">
                                <span className="text-xl sm:text-2xl font-extrabold text-amber-300 tabular-nums">
                                  {num(cand.votes)}
                                </span>
                                <span className="text-xs sm:text-sm text-blue-200/80 tabular-nums w-12 text-right">
                                  {cand.percentage}%
                                </span>
                              </div>
                            </div>

                            {/* Horizontal progress bar */}
                            <div className="mt-2 h-3 w-full rounded-full bg-white/10 overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all duration-500 ${
                                  idx === 0 && cand.votes > 0
                                    ? 'bg-gradient-to-r from-amber-400 via-yellow-300 to-amber-500'
                                    : isTop
                                    ? 'bg-gradient-to-r from-blue-500 via-sky-400 to-amber-300'
                                    : 'bg-slate-500/70'
                                }`}
                                style={{ width: `${barPct}%` }}
                              />
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Top-11 Cutoff Line */}
                      {showCutoffAfter && (
                        <div className="my-4 flex items-center gap-3">
                          <div className="flex-1 border-t-2 border-dashed border-amber-400/70" />
                          <span className="px-3 py-1 rounded-full bg-amber-400/20 border border-amber-400/60 text-amber-200 text-xs font-bold text-center">
                            {t.cutoffDivider}
                          </span>
                          <div className="flex-1 border-t-2 border-dashed border-amber-400/70" />
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </section>
            )}
          </>
        )}
      </main>

      <SponsorStrip dark />
    </div>
  );
}
