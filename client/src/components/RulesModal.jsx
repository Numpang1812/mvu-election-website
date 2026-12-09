import { BookOpen, X, CheckCircle2 } from 'lucide-react';
import { useLang } from '../context/LanguageContext';

export default function RulesModal({ open, onClose }) {
  const { t } = useLang();

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rules-modal-title"
    >
      <div className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
        <div className="bg-ceremonial-navy px-5 py-4 flex items-center justify-between text-white shrink-0">
          <div className="flex items-center gap-2.5">
            <BookOpen className="w-5 h-5 text-amber-300" />
            <h2 id="rules-modal-title" className="text-base sm:text-lg font-bold">
              {t.rulesTitle}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-blue-200 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            aria-label={t.closeBtn}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 sm:p-6 overflow-y-auto space-y-6 text-sm text-slate-700">
          {/* Round 1 */}
          <div className="rounded-xl bg-blue-50/70 border border-blue-200/80 p-4 sm:p-5">
            <h3 className="font-bold text-blue-950 text-base mb-3">{t.rulesR1Title}</h3>
            <ul className="space-y-2.5">
              {t.rulesR1Items.map((item, i) => (
                <li key={i} className="flex items-start gap-2.5 leading-relaxed">
                  <CheckCircle2 className="w-4 h-4 text-blue-700 shrink-0 mt-1" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Round 2 */}
          <div className="rounded-xl bg-amber-50/80 border border-amber-200 p-4 sm:p-5">
            <h3 className="font-bold text-amber-950 text-base mb-3">{t.rulesR2Title}</h3>
            <ul className="space-y-2.5">
              {t.rulesR2Items.map((item, i) => (
                <li key={i} className="flex items-start gap-2.5 leading-relaxed">
                  <CheckCircle2 className="w-4 h-4 text-amber-700 shrink-0 mt-1" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-semibold text-sm transition-colors cursor-pointer"
          >
            {t.closeBtn}
          </button>
        </div>
      </div>
    </div>
  );
}
