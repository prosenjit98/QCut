import type { Metadata, Viewport } from 'next';
import { Landing } from '@/components/landing/landing';

/**
 * Public landing page. Static (no session, no API calls). Staff reach the portal through "Staff sign in" (/login),
 * which forwards an already signed-in session to its home.
 */
export const dynamic = 'force-static';

const TITLE = 'QCut · Live walk-in queues for salons and parlours';
const DESCRIPTION =
  'Join your salon’s walk-in line from your phone, see your live place and wait, and walk in just before your turn. For barbershops, beauty parlours and unisex salons, starting in Kolkata. English, বাংলা, हिन्दी.';

const siteUrl = (() => {
  const raw = (process.env.NEXT_PUBLIC_SITE_URL ?? '').trim();
  try {
    return raw ? new URL(raw) : undefined;
  } catch {
    return undefined;
  }
})();

export const metadata: Metadata = {
  ...(siteUrl && { metadataBase: siteUrl }),
  title: { absolute: TITLE },
  description: DESCRIPTION,
  applicationName: 'QCut',
  keywords: ['salon queue', 'walk-in queue', 'barbershop', 'beauty parlour', 'unisex salon', 'Kolkata', 'live wait time'],
  robots: { index: true, follow: true },
  alternates: { canonical: '/' },
  openGraph: {
    type: 'website',
    url: '/',
    siteName: 'QCut',
    title: TITLE,
    description: DESCRIPTION,
    locale: 'en_IN',
  },
  twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION },
};

export const viewport: Viewport = { themeColor: '#071d29' };

export default function Home() {
  return <Landing />;
}
