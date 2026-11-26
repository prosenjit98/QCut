import { redirect } from 'next/navigation';

/** Short public URL; the canonical page is /legal/en/terms (also available in bn and hi). */
export default function Page() {
  redirect('/legal/en/terms');
}
