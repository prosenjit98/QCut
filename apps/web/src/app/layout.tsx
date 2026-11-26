import type { Metadata } from 'next';
import { Providers } from '@/lib/hooks';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'QCut admin', template: '%s · QCut' },
  description: 'QCut operations portal and public legal pages.',
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
