import { useState } from 'react';

const PALETTES = [
  'from-[#0b1f5b] to-[#1e40af]',
  'from-[#112a6c] to-[#0284c7]',
  'from-[#0f295c] to-[#1d4ed8]',
  'from-[#172554] to-[#2563eb]',
  'from-[#0c2340] to-[#0369a1]',
];

function getInitials(nameEn, ballotNumber) {
  const cleaned = String(nameEn || '')
    .replace(/^(Mr\.|Ms\.|Mrs\.|Dr\.|Prof\.)\s*/i, '')
    .trim();
  if (!cleaned) return `#${ballotNumber}`;
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

export default function CandidateAvatar({
  photoUrl,
  nameKm,
  nameEn,
  ballotNumber,
  size = 'md',
  className = '',
}) {
  const [imgError, setImgError] = useState(false);

  const sizeMap = {
    sm: 'w-11 h-11 text-sm rounded-xl',
    md: 'w-20 h-20 sm:w-24 sm:h-24 text-xl rounded-2xl',
    lg: 'w-24 h-24 sm:w-28 sm:h-28 text-2xl rounded-2xl',
  };

  const dims = sizeMap[size] || sizeMap.md;
  const gradient = PALETTES[(Number(ballotNumber) || 0) % PALETTES.length];
  const altText = nameKm || nameEn || `Candidate ${ballotNumber}`;

  if (photoUrl && !imgError) {
    return (
      <div className={`relative shrink-0 overflow-hidden bg-slate-200 ring-2 ring-amber-400/50 ${dims} ${className}`}>
        <img
          src={photoUrl}
          alt={altText}
          onError={() => setImgError(true)}
          className="h-full w-full object-cover object-top"
          loading="lazy"
        />
      </div>
    );
  }

  return (
    <div
      className={`relative shrink-0 overflow-hidden bg-gradient-to-br ${gradient} ring-2 ring-amber-400/60 flex flex-col items-center justify-center text-white select-none shadow-inner ${dims} ${className}`}
      aria-hidden="true"
    >
      <div
        className="absolute inset-0 opacity-15"
        style={{
          backgroundImage:
            'radial-gradient(circle at 20% 20%, #f5c451 1px, transparent 1px), radial-gradient(circle at 80% 80%, #93c5fd 1px, transparent 1px)',
          backgroundSize: '14px 14px',
        }}
      />
      <span className="relative font-latin font-bold tracking-wider drop-shadow-sm">
        {getInitials(nameEn, ballotNumber)}
      </span>
      <span className="relative mt-0.5 text-[10px] font-latin font-semibold text-amber-200/90 tracking-widest">
        #{String(ballotNumber).padStart(2, '0')}
      </span>
    </div>
  );
}
