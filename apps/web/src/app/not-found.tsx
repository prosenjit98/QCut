import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-3 p-8 text-center">
      <h1 className="text-2xl font-extrabold text-navy-900">Page not found</h1>
      <p className="text-sm text-muted">This address doesn&apos;t exist on QCut.</p>
      <div className="flex gap-4 text-sm font-semibold text-teal-deep">
        <Link href="/login" className="underline underline-offset-4">Staff sign-in</Link>
        <Link href="/legal/en/privacy" className="underline underline-offset-4">Privacy notice</Link>
      </div>
    </main>
  );
}
