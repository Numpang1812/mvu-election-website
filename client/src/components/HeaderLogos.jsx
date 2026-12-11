const logos = [
  { src: '/assets/logos/mvuac.png', alt: 'MVU Alumni Association of Cambodia' },
  { src: '/assets/logos/nuck.png', alt: 'National University of Cheasim Kamchaymear' },
];

export default function HeaderLogos({ compact = false }) {
  const size = compact ? 'size-10' : 'size-10 sm:size-14';

  return (
    <div className="flex shrink-0 items-center gap-2 sm:gap-3">
      {logos.map(({ src, alt }) => (
        <img
          key={src}
          src={src}
          alt={alt}
          className={`${size} rounded-full bg-white object-contain p-0.5 shadow-md ring-2 ring-amber-300/70`}
        />
      ))}
    </div>
  );
}
