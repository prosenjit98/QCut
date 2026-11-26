import { Icon } from '@/components/icons';
import { Container, SectionHeading } from './primitives';

/** Pilot zones from PRD §1.6 (ADM-07). */
const ZONES = [
  { key: 'A', name: 'South Kolkata', areas: 'Ballygunge, Gariahat, Jadavpur, Tollygunge and Behala' },
  { key: 'B', name: 'Salt Lake and New Town', areas: 'Bidhannagar and New Town' },
  { key: 'C', name: 'North Kolkata', areas: 'Shyambazar and Hatibagan' },
];

export function Kolkata() {
  return (
    <section id="kolkata" aria-labelledby="kolkata-title" className="lp-band relative overflow-hidden py-20 text-white sm:py-28">
      <div className="lp-dots pointer-events-none absolute inset-0 opacity-70" aria-hidden />
      <Container className="relative">
        <div className="grid items-center gap-14 lg:grid-cols-[1.1fr_0.9fr]">
          <div>
            <SectionHeading
              id="kolkata-title"
              dark
              eyebrow="Pilot city"
              title={
                <>
                  Starting in <span className="lp-accent">Kolkata</span>.
                </>
              }
              lede="QCut launches first in three parts of the city, in Bengali, English and Hindi. More neighbourhoods follow as salons join."
            />
            <ul className="mt-10 space-y-3">
              {ZONES.map((z) => (
                <li key={z.key} className="flex items-start gap-4 rounded-2xl bg-white/[0.05] p-4 ring-1 ring-white/10 sm:p-5">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-deep text-[15px] font-extrabold text-white">{z.key}</span>
                  <div>
                    <h3 className="text-[16px] font-bold">{z.name}</h3>
                    <p className="mt-0.5 text-[14px] text-slate-300">{z.areas}</p>
                  </div>
                </li>
              ))}
            </ul>
            <p className="mt-8 flex items-start gap-3 text-[14.5px] leading-relaxed text-slate-300">
              <Icon name="users" className="mt-0.5 h-5 w-5 shrink-0 text-teal-300" />
              <span>
                <strong className="font-semibold text-white">Own a salon or parlour in these areas?</strong> Our field team can visit your shop and help you set
                up QCut.
              </span>
            </p>
          </div>
          <CityMap />
        </div>
      </Container>
    </section>
  );
}

/** A stylised, not-to-scale sketch: the Hooghly on the west, the three pilot zones as glowing areas. */
function CityMap() {
  return (
    <div className="relative mx-auto w-full max-w-[460px]" role="img" aria-label="Stylised map of Kolkata showing the three pilot zones: north, south, and Salt Lake with New Town.">
      <svg viewBox="0 0 400 440" className="h-auto w-full" aria-hidden>
        <defs>
          <radialGradient id="lp-zone" cx="50%" cy="50%" r="50%">
            <stop offset="0" stopColor="#2dd4bf" stopOpacity="0.45" />
            <stop offset="0.6" stopColor="#14b8a6" stopOpacity="0.14" />
            <stop offset="1" stopColor="#14b8a6" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="lp-river" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#38bdf8" stopOpacity="0.55" />
            <stop offset="1" stopColor="#38bdf8" stopOpacity="0.2" />
          </linearGradient>
          <clipPath id="lp-map-clip">
            <rect x="0" y="0" width="400" height="440" rx="32" />
          </clipPath>
          <pattern id="lp-grid" width="20" height="20" patternUnits="userSpaceOnUse">
            <path d="M20 0H0V20" fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth="1" />
          </pattern>
        </defs>
        <rect x="0" y="0" width="400" height="440" rx="32" fill="rgba(255,255,255,0.03)" stroke="rgba(255,255,255,0.1)" />
        <rect x="0" y="0" width="400" height="440" rx="32" fill="url(#lp-grid)" />
        <g clipPath="url(#lp-map-clip)">
        {/* river */}
        <path d="M70 -10 C 110 60, 60 120, 95 190 S 70 300, 120 360 S 110 430, 90 460" fill="none" stroke="url(#lp-river)" strokeWidth="16" strokeLinecap="round" />
        <text x="44" y="250" fill="rgba(186,230,253,0.55)" fontSize="11" fontWeight="600" transform="rotate(-78 44 250)">
          Hooghly
        </text>
        {/* roads */}
        <g fill="none" stroke="rgba(255,255,255,0.09)" strokeWidth="2">
          <path d="M150 20 C 170 140, 180 260, 200 420" />
          <path d="M120 230 C 210 220, 290 210, 390 180" />
          <path d="M140 120 C 220 140, 300 120, 390 100" />
        </g>
        </g>
        {/* zones */}
        <Zone cx={175} cy={110} r={70} label="C" name="Shyambazar · Hatibagan" />
        <Zone cx={300} cy={170} r={82} label="B" name="Salt Lake · New Town" />
        <Zone cx={210} cy={330} r={98} label="A" name="South Kolkata" />
      </svg>
      <p className="mt-3 text-center text-[12px] text-slate-400">Illustration, not to scale</p>
    </div>
  );
}

function Zone({ cx, cy, r, label, name }: { cx: number; cy: number; r: number; label: string; name: string }) {
  return (
    <g>
      <circle cx={cx} cy={cy} r={r} fill="url(#lp-zone)" />
      <circle cx={cx} cy={cy} r={r * 0.62} fill="none" stroke="rgba(94,234,212,0.35)" strokeDasharray="3 5" />
      <circle cx={cx} cy={cy} r="15" fill="#0a766c" stroke="#5eead4" strokeWidth="2" />
      <text x={cx} y={cy + 5} textAnchor="middle" fill="#fff" fontSize="14" fontWeight="800">
        {label}
      </text>
      <text x={cx} y={cy + 36} textAnchor="middle" fill="#e2e8f0" fontSize="12" fontWeight="600">
        {name}
      </text>
    </g>
  );
}
