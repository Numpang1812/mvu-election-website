import { CheckCircle2, RotateCcw, BarChart3, ShieldCheck, Crown, Award, FileBadge } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useLang } from '../context/LanguageContext';
import CandidateAvatar from './CandidateAvatar';

export default function VoteReceipt({ receipt, onResetForNextVoter }) {
  const { lang, t, num } = useLang();

  const isRound2 = receipt.round === 2 && receipt.selections;
  const candidate = receipt.candidate;
  const primaryName = candidate ? (lang === 'km' ? candidate.name_km : candidate.name_en) : '';
  const votedTime = new Date(receipt.voted_at).toLocaleTimeString(
    lang === 'km' ? 'km-KH' : 'en-US',
    { hour: '2-digit', minute: '2-digit', second: '2-digit' }
  );

  const roleEntries = isRound2
    ? [
        {
          key: 'president',
          label: t.rolePresident,
          cand: receipt.selections.president,
          badgeCls: 'bg-amber-400 text-slate-950',
          Icon: Crown,
        },
        {
          key: 'vice_president',
          label: t.roleVicePresident,
          cand: receipt.selections.vice_president,
          badgeCls: 'bg-blue-700 text-white',
          Icon: Award,
        },
        {
          key: 'secretary_general',
          label: t.roleSecretaryGeneral,
          cand: receipt.selections.secretary_general,
          badgeCls: 'bg-emerald-600 text-white',
          Icon: FileBadge,
        },
      ]
    : [];

  return (
    <section className="max-w-xl mx-auto px-4 py-8 sm:py-12">
      <div className="bg-white rounded-3xl shadow-xl border border-slate-200 overflow-hidden">
        {/* Celebratory ceremonial emerald/navy header */}
        <div className="bg-gradient-to-br from-emerald-700 via-emerald-600 to-teal-700 px-6 py-8 text-center text-white relative">
          <div className="w-16 h-16 mx-auto rounded-full bg-white/15 ring-4 ring-white/25 flex items-center justify-center">
            <CheckCircle2 className="w-10 h-10 text-amber-200" />
          </div>
          <h2 className="mt-4 text-2xl sm:text-3xl font-bold">{t.receiptTitle}</h2>
          <p className="mt-2 text-sm text-emerald-50/95 leading-relaxed max-w-md mx-auto">
            {t.receiptSubtitle}
          </p>
        </div>

        <div className="p-6 sm:p-8 space-y-6">
          {/* Voted candidate(s) card */}
          <div>
            <p className={`text-xs font-semibold uppercase text-slate-500 mb-2 ${lang === 'en' ? 'tracking-wider' : ''}`}>
              {t.receiptVotedFor}
            </p>
            {isRound2 ? (
              <div className="space-y-2.5">
                {roleEntries.map(({ key, label, cand, badgeCls, Icon }) =>
                  cand ? (
                    <div
                      key={key}
                      className="flex items-center gap-3.5 p-3.5 rounded-2xl bg-slate-50 border border-slate-200"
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
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${badgeCls}`}
                        >
                          <Icon className="w-3 h-3 shrink-0" />
                          <span>{label}</span>
                        </span>
                        <p className="mt-1 text-base font-bold text-slate-900 truncate">
                          #{lang === 'km' ? num(cand.ballot_number) : String(cand.ballot_number).padStart(2, '0')}{' '}
                          {lang === 'km' ? cand.name_km : cand.name_en}
                        </p>
                        <p className="text-xs text-slate-500 truncate">
                          {lang === 'km' ? cand.name_en : cand.name_km}
                        </p>
                      </div>
                    </div>
                  ) : null
                )}
              </div>
            ) : candidate ? (
              <div className="flex items-center gap-4 p-4 rounded-2xl bg-slate-50 border border-slate-200">
                <CandidateAvatar
                  photoUrl={candidate.photo_url}
                  nameKm={candidate.name_km}
                  nameEn={candidate.name_en}
                  ballotNumber={candidate.ballot_number}
                  size="md"
                />
                <div>
                  <span className="inline-block px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-800 text-amber-200">
                    {t.ballotNumberPrefix} {num(candidate.ballot_number)}
                  </span>
                  <p className="mt-1.5 text-lg font-bold text-slate-900">{primaryName}</p>
                  <p className="text-xs text-slate-500">
                    {lang === 'km' ? candidate.name_en : candidate.name_km}
                  </p>
                </div>
              </div>
            ) : null}
          </div>

          {/* Receipt details */}
          <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
              <dt className="text-xs text-slate-500">{t.receiptRef}</dt>
              <dd className="mt-1 font-latin font-bold text-slate-900 tracking-wider">
                {receipt.receipt_hash}
              </dd>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
              <dt className="text-xs text-slate-500">{t.receiptRound}</dt>
              <dd className="mt-1 font-bold text-blue-900">
                {receipt.round === 1 ? t.round1Tab : t.round2Tab}
              </dd>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
              <dt className="text-xs text-slate-500">{t.receiptTime}</dt>
              <dd className="mt-1 font-semibold text-slate-800 tabular-nums">{votedTime}</dd>
            </div>
          </dl>

          <div className="flex items-center gap-2 text-xs text-slate-500 bg-blue-50/60 border border-blue-100 rounded-xl px-3.5 py-2.5">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{t.confirmSecretNote}</span>
          </div>

          {/* Actions */}
          <div className="flex flex-col sm:flex-row gap-3 pt-1">
            <button
              type="button"
              onClick={onResetForNextVoter}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-semibold text-sm transition-colors duration-200 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>{t.voteAnotherBtn}</span>
            </button>
            <Link
              to="/results"
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-semibold text-sm shadow-sm transition-colors duration-200"
            >
              <BarChart3 className="w-4 h-4" />
              <span>{t.viewLiveResultsBtn}</span>
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
