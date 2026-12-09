import { Check, GraduationCap, Briefcase, Quote } from 'lucide-react';
import { useLang } from '../context/LanguageContext';
import CandidateAvatar from './CandidateAvatar';

function formatQuote(text, lang) {
  const cleaned = String(text || '')
    .trim()
    .replace(/^[«“"']+|[»”"']+$/g, '');
  if (!cleaned) return '';
  return lang === 'km' ? `«${cleaned}»` : `“${cleaned}”`;
}

export default function CandidateCard({ candidate, selected, disabled, onSelect }) {
  const { lang, t, num } = useLang();

  const primaryName = lang === 'km' ? candidate.name_km : candidate.name_en;
  const secondaryName = lang === 'km' ? candidate.name_en : candidate.name_km;
  const generation = lang === 'km' ? candidate.generation_km : candidate.generation_en;
  const role = lang === 'km' ? candidate.role_km : candidate.role_en;
  const bio = lang === 'km' ? candidate.bio_km : candidate.bio_en;
  const paddedBallot = String(candidate.ballot_number).padStart(2, '0');

  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      disabled={disabled}
      onClick={() => onSelect(candidate.id)}
      className={`group w-full h-full flex flex-col text-left rounded-2xl border-2 overflow-hidden transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 ${
        disabled
          ? 'opacity-60 cursor-not-allowed bg-slate-50 border-slate-200'
          : 'cursor-pointer'
      } ${
        selected
          ? 'bg-blue-50/55 border-blue-700 shadow-lg ring-2 ring-amber-400/60'
          : 'bg-white border-slate-200 shadow-xs hover:border-blue-400 hover:shadow-md'
      }`}
    >
      {/* Ceremonial Navy Header Strip with Watermark Number & Generation Crest */}
      <span
        className={`relative w-full h-16 px-4 sm:px-5 flex items-center justify-end overflow-hidden shrink-0 transition-colors duration-200 ${
          selected
            ? 'bg-gradient-to-r from-[#0a1d57] via-[#13389e] to-[#1d4ed8]'
            : 'bg-gradient-to-r from-[#07143b] via-[#0e266d] to-[#163c9e]'
        }`}
      >
        {/* Subtle ceremonial dot-lattice texture */}
        <span
          className="absolute inset-0 opacity-20 pointer-events-none"
          style={{
            backgroundImage: 'radial-gradient(rgba(255,255,255,0.28) 1px, transparent 1px)',
            backgroundSize: '12px 12px',
          }}
          aria-hidden="true"
        />

        {/* Oversized architectural watermark ballot number */}
        <span
          className="absolute right-4 -bottom-3 font-latin font-black text-6xl leading-none text-white/10 select-none tabular-nums pointer-events-none"
          aria-hidden="true"
        >
          {paddedBallot}
        </span>

        {/* Gold foil bottom hairline */}
        <span
          className="absolute inset-x-0 bottom-0 h-[2px] bg-gradient-to-r from-amber-500 via-yellow-300 to-amber-500"
          aria-hidden="true"
        />

        {/* Generation crest pill */}
        {generation && (
          <span className="relative z-10 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-950/35 text-amber-200 border border-amber-300/35 backdrop-blur-xs max-w-[66%] truncate">
            <GraduationCap className="w-3.5 h-3.5 text-amber-300 shrink-0" />
            <span className="truncate">{generation}</span>
          </span>
        )}
      </span>

      {/* Card Body */}
      <span className="flex-1 w-full flex flex-col px-4 sm:px-5 pb-5">
        {/* Overlapping Portrait + Gold Ballot Medallion + Tactile Select Seal */}
        <span className="flex items-end justify-between gap-3 -mt-10 relative z-10">
          <span className="relative inline-block shrink-0">
            <span
              className={`block p-1 rounded-[18px] shadow-lg transition-colors duration-200 ${
                selected ? 'bg-blue-50' : 'bg-white'
              }`}
            >
              <CandidateAvatar
                photoUrl={candidate.photo_url}
                nameKm={candidate.name_km}
                nameEn={candidate.name_en}
                ballotNumber={candidate.ballot_number}
                size="md"
              />
            </span>
            <span
              className="absolute -bottom-1.5 -right-2 px-2 py-0.5 rounded-full bg-gradient-to-br from-amber-300 via-amber-400 to-yellow-500 text-slate-950 font-extrabold text-xs shadow-sm ring-2 ring-white tabular-nums"
              title={`${t.ballotNumberPrefix} ${num(candidate.ballot_number)}`}
            >
              #{lang === 'km' ? num(candidate.ballot_number) : paddedBallot}
            </span>
          </span>

          {/* Official (O) Radio Seal Pill */}
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border-2 text-xs font-bold transition-colors duration-200 shrink-0 ${
              selected
                ? 'bg-blue-700 border-blue-700 text-white shadow-sm'
                : 'bg-white border-slate-300 text-slate-700 group-hover:border-blue-500 group-hover:text-blue-900'
            }`}
          >
            <span
              className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
                selected
                  ? 'border-white bg-white text-blue-700'
                  : 'border-slate-400 group-hover:border-blue-600'
              }`}
              aria-hidden="true"
            >
              {selected && <Check className="w-3 h-3 stroke-[3.5]" />}
            </span>
            <span>{selected ? t.selectedLabel : t.selectBtnLabel}</span>
          </span>
        </span>

        {/* Candidate Name & Profession */}
        <span className="block mt-3.5">
          <span className="block text-base sm:text-lg font-bold text-slate-900 leading-snug">
            {primaryName}
          </span>
          {secondaryName && secondaryName !== primaryName && (
            <span className="block text-xs sm:text-sm font-medium text-slate-500 mt-0.5">
              {secondaryName}
            </span>
          )}
          {role && (
            <span className="inline-flex items-center gap-1.5 mt-2 text-xs font-semibold text-blue-900">
              <Briefcase className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              <span>{role}</span>
            </span>
          )}
        </span>

        {/* Manifesto / Pledge Pull-Quote */}
        {bio && (
          <span
            className={`mt-auto pt-3 block`}
          >
            <span
              className={`flex items-start gap-2 pl-3 pr-3 py-2.5 rounded-r-xl border-l-[3px] transition-colors ${
                selected
                  ? 'bg-white/90 border-blue-700 text-slate-700'
                  : 'bg-slate-50 border-amber-400 text-slate-600 group-hover:bg-blue-50/35'
              }`}
            >
              <Quote className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="text-xs sm:text-sm leading-relaxed">
                {formatQuote(bio, lang)}
              </span>
            </span>
          </span>
        )}
      </span>
    </button>
  );
}
