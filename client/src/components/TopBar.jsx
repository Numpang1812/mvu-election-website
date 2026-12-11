import { BookOpen, Calendar, MapPin } from 'lucide-react';
import { useLang } from '../context/LanguageContext';
import HeaderLogos from './HeaderLogos';

export default function TopBar({ settings, onOpenRules }) {
  const { lang, setLang, t } = useLang();

  const activeRound = settings?.active_round ?? 1;
  const status = settings?.status ?? 'not_started';

  const statusConfig = {
    not_started: {
      dot: 'bg-sky-300',
      pill: 'bg-sky-500/20 text-sky-100 border-sky-300/40',
      label: t.statusNotStarted,
    },
    open: {
      dot: 'bg-emerald-400',
      pill: 'bg-emerald-500/20 text-emerald-100 border-emerald-400/40',
      label: t.statusOpen,
    },
    waiting: {
      dot: 'bg-amber-400',
      pill: 'bg-amber-500/20 text-amber-100 border-amber-400/40',
      label: t.statusWaiting,
    },
    closed: {
      dot: 'bg-rose-400',
      pill: 'bg-rose-500/20 text-rose-100 border-rose-400/40',
      label: t.statusClosed,
    },
  }[status] || {
    dot: 'bg-sky-300',
    pill: 'bg-sky-500/20 text-sky-100 border-sky-300/40',
    label: t.statusNotStarted,
  };

  return (
    <header className="bg-ceremonial-navy text-white relative overflow-hidden shadow-lg">
      {/* Subtle top gold ornamental bar */}
      <div className="h-1 w-full bg-gradient-to-r from-amber-500 via-yellow-300 to-amber-500" />

      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-4 sm:py-6">
        {/* Top utility row: Org badge + Rules + Language switch */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <HeaderLogos />
            <div className="min-w-0">
              <p className="text-[11px] sm:text-xs font-semibold tracking-wide text-amber-300 uppercase">
                {t.orgShort}
              </p>
              <h1 className="text-sm sm:text-lg md:text-xl font-bold leading-snug text-white">
                {lang === 'km'
                  ? settings?.title_km || t.orgName
                  : settings?.title_en || t.orgName}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenRules}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium bg-white/10 hover:bg-white/20 text-white border border-white/20 transition-colors duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
            >
              <BookOpen className="w-4 h-4 text-amber-300" />
              <span>{t.rulesBtn}</span>
            </button>

            <div
              className="inline-flex rounded-lg bg-slate-950/40 p-0.5 border border-white/20"
              role="group"
              aria-label="Language switcher"
            >
              <button
                type="button"
                onClick={() => setLang('km')}
                className={`px-2.5 py-1 rounded-md text-xs sm:text-sm font-semibold transition-colors duration-200 cursor-pointer ${
                  lang === 'km'
                    ? 'bg-amber-400 text-slate-950 shadow-sm'
                    : 'text-blue-100 hover:text-white'
                }`}
              >
                ខ្មែរ
              </button>
              <button
                type="button"
                onClick={() => setLang('en')}
                className={`px-2.5 py-1 rounded-md text-xs sm:text-sm font-semibold font-latin transition-colors duration-200 cursor-pointer ${
                  lang === 'en'
                    ? 'bg-amber-400 text-slate-950 shadow-sm'
                    : 'text-blue-100 hover:text-white'
                }`}
              >
                EN
              </button>
            </div>
          </div>
        </div>

        {/* Event info + Active Round Status Strip */}
        <div className="mt-4 pt-4 border-t border-white/15 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {status === 'not_started' ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs sm:text-sm font-semibold bg-white/10 text-blue-100 border border-white/25">
                {t.preElectionBadge}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs sm:text-sm font-semibold bg-amber-400/20 text-amber-200 border border-amber-300/40">
                {activeRound === 1 ? t.round1Badge : t.round2Badge}
              </span>
            )}
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs sm:text-sm font-medium border ${statusConfig.pill}`}
            >
              <span className={`w-2 h-2 rounded-full ${statusConfig.dot}`} />
              {statusConfig.label}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-blue-100/90">
            <span className="inline-flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              {lang === 'km' ? settings?.event_date_km : settings?.event_date_en}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              {lang === 'km' ? settings?.venue_km : settings?.venue_en}
            </span>
          </div>
        </div>
      </div>

      {/* Bottom ceremonial accent */}
      <div className="h-1 w-full bg-gradient-to-r from-blue-500/60 via-amber-400/90 to-blue-500/60" />
    </header>
  );
}
