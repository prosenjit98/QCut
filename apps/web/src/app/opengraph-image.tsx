import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';

/** Share card for the public landing page, rendered once at build time (next/og ships with Next; no fetches). */
export const alt = 'QCut: live walk-in queues for salons and parlours, starting in Kolkata';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default async function OpengraphImage() {
  const logo = await readFile(join(process.cwd(), 'public', 'qcut-wordmark-dark.png'));
  const logoSrc = `data:image/png;base64,${logo.toString('base64')}`;
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          padding: '72px 80px',
          color: '#fff',
          backgroundColor: '#071d29',
          backgroundImage:
            'radial-gradient(circle at 85% 30%, rgba(20,184,166,0.35) 0%, rgba(20,184,166,0) 45%), radial-gradient(circle at 0% 100%, rgba(16,185,129,0.22) 0%, rgba(16,185,129,0) 45%)',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', flex: 1 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={logoSrc} width={206} height={94} alt="" />
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ fontSize: 76, fontWeight: 700, letterSpacing: -2, lineHeight: 1.05 }}>Skip the wait at the salon.</div>
            <div style={{ marginTop: 24, fontSize: 32, color: '#cbd5e1', lineHeight: 1.35, maxWidth: 820 }}>
              Join the walk-in line from your phone. See your live place and wait, and walk in on your turn.
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', fontSize: 26, color: '#99f6e4' }}>
            <div style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: '#34d399', marginRight: 14 }} />
            Starting in Kolkata · Barbershops, beauty parlours and unisex salons
          </div>
        </div>
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignSelf: 'center',
            width: 270,
            padding: 28,
            borderRadius: 32,
            backgroundColor: '#fff',
            color: '#071d29',
            boxShadow: '0 30px 60px rgba(0,0,0,0.45)',
            transform: 'rotate(-5deg)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', fontSize: 20, color: '#166534', fontWeight: 700 }}>
            <div style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: '#10b981', marginRight: 8 }} />
            Live
          </div>
          <div style={{ display: 'flex', marginTop: 10, fontSize: 20, color: '#475569' }}>Your token</div>
          <div style={{ display: 'flex', fontSize: 96, fontWeight: 700, letterSpacing: -3, lineHeight: 1 }}>#12</div>
          <div style={{ display: 'flex', marginTop: 18, fontSize: 22, fontWeight: 700 }}>3 ahead · 10–20 min</div>
          <div style={{ display: 'flex', marginTop: 16, height: 12, borderRadius: 6, backgroundColor: '#e3f2ef' }}>
            <div style={{ width: '68%', height: 12, borderRadius: 6, backgroundColor: '#14b8a6' }} />
          </div>
        </div>
      </div>
    ),
    size,
  );
}
