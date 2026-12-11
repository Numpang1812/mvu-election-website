import { useLang } from '../context/LanguageContext';

const LOGOS = [
  { src: '/assets/logos/mfwpc.png', alt: 'Maharishi Foundation for World Peace Cambodia', h: 'h-12 sm:h-14' },
  { src: '/assets/logos/sma.png', alt: 'SMA & Associates', h: 'h-9 sm:h-10' },
  { src: '/assets/logos/hlb.png', alt: 'HLB Cambodia', h: 'h-8 sm:h-9' },
  { src: '/assets/logos/apv.png', alt: 'APV Certified Public Accountants', h: 'h-11 sm:h-12' },
  { src: '/assets/logos/bd.webp', alt: 'Big Dutchman', h: 'h-11 sm:h-12' },
  { src: '/assets/logos/gowel.webp', alt: 'GOWEL', h: 'h-10 sm:h-11' },
  { src: '/assets/logos/besafe.webp', alt: 'BESAFE Electrical Engineering', h: 'h-11 sm:h-12' },
  { src: '/assets/logos/raly-cafe.webp', alt: 'Raly Café', h: 'h-12 sm:h-14' },
];

export default function SponsorStrip({ dark = false }) {
  const { lang, t } = useLang();

  return (
    <footer
      className={
        dark
          ? 'border-t border-white/10 bg-slate-950/60 backdrop-blur-sm py-4 px-4'
          : 'border-t border-slate-200 bg-white py-6 px-4 pb-28 sm:pb-24'
      }
    >
      <div className="max-w-5xl mx-auto">
        <p
          className={`text-center text-xs font-semibold uppercase mb-4 ${
            lang === 'en' ? 'tracking-wide' : ''
          } ${
            dark ? 'text-blue-200/70' : 'text-slate-500'
          }`}
        >
          {t.sponsorsTitle}
        </p>

        <div
          className={`flex flex-wrap items-center justify-center gap-5 sm:gap-8 ${
            dark ? 'bg-white/95 rounded-2xl px-5 py-3 shadow-inner' : ''
          }`}
        >
          {LOGOS.map((logo) => (
            <img
              key={logo.src}
              src={logo.src}
              alt={logo.alt}
              className={`${logo.h} w-auto object-contain`}
              loading="lazy"
            />
          ))}
        </div>

        <p
          className={`mt-4 text-center text-[11px] sm:text-xs ${
            dark ? 'text-blue-200/60' : 'text-slate-500'
          }`}
        >
          MVUAC • {t.orgName}
        </p>
      </div>
    </footer>
  );
}
