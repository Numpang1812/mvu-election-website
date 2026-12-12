import { Link } from 'react-router-dom';
import { ShieldCheck, AlertTriangle, Loader2, X, BarChart3, Crown, Award, FileBadge } from 'lucide-react';
import { useLang } from '../context/LanguageContext';
import CandidateAvatar from './CandidateAvatar';

export default function ConfirmVoteModal({
  candidate,
  selections = null,
  round,
  submitting,
  errorMsg,
  codeAlreadyUsed = false,
  onCancel,
  onConfirm,
}) {
  const { lang, t, num } = useLang();

  const isRound2 = round === 2 && selections;
  if (!isRound2 && !candidate) return null;

  const roleEntries = isRound2
    ? [
        {
          key: 'president',
          label: t.rolePresident,
          cand: selections.president,
          badgeCls: 'bg-amber-400 text-slate-950',
          Icon: Crown,
        },
        {
          key: 'vice_president',
          label: t.roleVicePresident,
          cand: selections.vice_president,
          badgeCls: 'bg-blue-700 text-white',
          Icon: Award,
        },
        {
          key: 'secretary_general',
          label: t.roleSecretaryGeneral,
          cand: selections.secretary_general,
          badgeCls: 'bg-emerald-600 text-white',
          Icon: FileBadge,
        },
      ]
    : [];

  if (isRound2 && roleEntries.some((entry) => !entry.cand)) return null;

  const primaryName = !isRound2 ? (lang === 'km' ? candidate.name_km : candidate.name_en) : '';
  const secondaryName = !isRound2 ? (lang === 'km' ? candidate.name_en : candidate.name_km) : '';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-vote-title"
    >
      <div className="w-full max-w-md max-h-[92vh] flex flex-col rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
        {/* Top bar */}
        <div className="bg-ceremonial-navy px-5 py-4 flex items-center justify-between text-white shrink-0">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-amber-300" />
            <h2 id="confirm-vote-title" className="text-base sm:text-lg font-bold">
              {t.confirmTitle}
            </h2>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onCancel}
            className="p-1 rounded-lg text-blue-200 hover:text-white hover:bg-white/10 transition-colors cursor-pointer disabled:opacity-40"
            aria-label={t.closeBtn}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-4 overflow-y-auto">
          {/* Selected candidate(s) preview */}
          {isRound2 ? (
            <div className="space-y-2.5">
              {roleEntries.map(({ key, label, cand, badgeCls, Icon }) => (
                <div
                  key={key}
                  className="flex items-center gap-3 p-3 rounded-xl bg-blue-50/70 border border-blue-200"
                >
                  <CandidateAvatar
                    photoUrl={cand.photo_url}
                    nameKm={cand.name_km}
                    nameEn={cand.name_en}
                    ballotNumber={cand.ballot_number}
                    size="sm"
                  />
                  <div className="min-w-0 flex-1">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-extrabold ${badgeCls}`}
                    >
                      <Icon className="w-3 h-3 shrink-0" />
                      <span>{label}</span>
                    </span>
                    <p className="mt-1 text-sm font-bold text-slate-900 leading-snug truncate">
                      #{lang === 'km' ? num(cand.ballot_number) : String(cand.ballot_number).padStart(2, '0')}{' '}
                      {lang === 'km' ? cand.name_km : cand.name_en}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-4 p-4 rounded-xl bg-blue-50/80 border border-blue-200">
              <CandidateAvatar
                photoUrl={candidate.photo_url}
                nameKm={candidate.name_km}
                nameEn={candidate.name_en}
                ballotNumber={candidate.ballot_number}
                size="md"
              />
              <div className="min-w-0">
                <span className="inline-block px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-800 text-amber-200">
                  {t.ballotNumberPrefix} {num(candidate.ballot_number)}
                </span>
                <p className="mt-1.5 text-lg font-bold text-slate-900 leading-snug">
                  {primaryName}
                </p>
                {secondaryName && secondaryName !== primaryName && (
                  <p className="text-xs font-medium text-slate-600">{secondaryName}</p>
                )}
                <p className="mt-1 text-xs font-semibold text-blue-800">
                  {round === 1 ? t.round1Badge : t.round2Badge}
                </p>
              </div>
            </div>
          )}

          {/* Warning & privacy assurance */}
          <div className="space-y-2.5">
            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs sm:text-sm text-amber-950">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <p className="leading-relaxed">{t.confirmWarning}</p>
            </div>
            <div className="flex items-start gap-2.5 px-3 py-2 text-xs text-slate-600">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <p className="leading-relaxed">{t.confirmSecretNote}</p>
            </div>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs sm:text-sm font-medium text-rose-800 space-y-2.5"
            >
              <p>{errorMsg}</p>
              {codeAlreadyUsed && (
                <Link
                  to="/results"
                  className="inline-flex items-center justify-center gap-1.5 w-full px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-bold shadow-xs transition-colors"
                >
                  <BarChart3 className="w-4 h-4" />
                  <span>{t.viewLiveResultsBtn}</span>
                </Link>
              )}
            </div>
          )}

          {/* Action buttons */}
          <div className="flex items-center gap-3 pt-2">
            <button
              type="button"
              disabled={submitting}
              onClick={onCancel}
              className="flex-1 px-4 py-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-sm transition-colors duration-200 cursor-pointer disabled:opacity-50"
            >
              {t.cancelBtn}
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={onConfirm}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold text-sm shadow-md transition-colors duration-200 cursor-pointer disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{t.submittingVote}</span>
                </>
              ) : (
                <span>{t.confirmSubmitBtn}</span>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
