/** Every admin list returns `{ items: [...] }` (API.md §10 "List shape"). Empty while loading. */
export function asList<T>(data: { items?: T[] } | null | undefined): T[] {
  return data?.items ?? [];
}

/** First zod issue as "path: message". */
export function firstIssue(err: { issues: { path: (string | number)[]; message: string }[] }): string {
  const i = err.issues[0];
  return i ? `${i.path.join('.') || 'value'}: ${i.message}` : 'Invalid value';
}
