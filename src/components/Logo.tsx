export function Logo({ size = 28, withName = true }: { size?: number; withName?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <svg width={size} height={size} viewBox="0 0 128 128" aria-hidden="true">
        <defs>
          <linearGradient id="t2g" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#7a5cff" />
            <stop offset="1" stopColor="#5b2ee5" />
          </linearGradient>
        </defs>
        <rect width="128" height="128" rx="31" fill="url(#t2g)" />
        {/* 7-segment "2" */}
        <g fill="#fff">
          <rect x="38" y="30" width="52" height="12" rx="3" />
          <rect x="78" y="30" width="12" height="35" rx="3" />
          <rect x="38" y="58" width="52" height="12" rx="3" />
          <rect x="38" y="70" width="12" height="28" rx="3" />
          <rect x="38" y="86" width="52" height="12" rx="3" />
        </g>
      </svg>
      {withName && <span className="text-[15px] font-bold tracking-tight">2thenticator</span>}
    </div>
  );
}
