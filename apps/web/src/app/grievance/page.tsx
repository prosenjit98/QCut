import { redirect } from 'next/navigation';

/** Short public URL; the canonical page is /legal/en/grievance (also available in bn and hi). */
export default function Page() {
  redirect('/legal/en/grievance');
}
