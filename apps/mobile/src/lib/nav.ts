/**
 * Path-style navigation on top of React Navigation (same pattern as the reference app).
 *
 * Screens navigate with paths such as `/salon/abc` or `/c/queue`. This module maps them to React Navigation routes
 * (route names are the path patterns, e.g. `salon/:id`) so screen code stays independent of the navigator tree.
 * Push notification taps and deep links (`qcut://…`) use the same paths.
 */
import { CommonActions, createNavigationContainerRef, StackActions, useRoute } from '@react-navigation/native';
import { useEffect } from 'react';

export const navigationRef = createNavigationContainerRef<Record<string, object | undefined>>();

/** Bottom-tab groups: `/c/explore` (customer), `/o/queue` (owner). */
export const TAB_GROUPS: Record<string, string[]> = {
  c: ['explore', 'queue', 'history', 'account'],
  o: ['queue', 'insights', 'salon', 'feedback', 'more'],
};

/** Stack route patterns (names of the root stack screens). */
export const STACK_PATTERNS = [
  'intro', 'welcome', 'phone', 'otp', 'role', 'consent', 'privacy',
  'salon/:id', 'join/:id', 'rate/:entryId',
  'o/register', 'o/drafts', 'o/details', 'o/pin-location', 'o/photos', 'o/hours', 'o/services', 'o/reels', 'o/settings', 'o/board',
  'o/pin-reset',
] as const;

export type Href = string;
interface Target {
  name: string;
  params?: Record<string, unknown>;
}

function parseQuery(q: string | undefined) {
  const out: Record<string, string> = {};
  if (!q) return out;
  for (const part of q.split('&')) {
    if (!part) continue;
    const [k, v = ''] = part.split('=');
    out[decodeURIComponent(k)] = decodeURIComponent(v.replace(/\+/g, ' '));
  }
  return out;
}

/** Resolve an app path to a route name + params. Unknown paths fall back to the role's home tab group. */
export function resolveHref(href: Href): Target | null {
  const [rawPath, query] = href.split('?');
  const path = rawPath.replace(/^\/+|\/+$/g, '');
  const params = parseQuery(query);
  if (!path) return null;
  const segs = path.split('/');
  if (TAB_GROUPS[segs[0]] && (segs.length === 1 || TAB_GROUPS[segs[0]].includes(segs[1]))) {
    const screen = segs[1] ?? TAB_GROUPS[segs[0]][0];
    return { name: segs[0], params: { screen, params } };
  }
  for (const pattern of STACK_PATTERNS) {
    const ps = pattern.split('/');
    if (ps.length !== segs.length) continue;
    const found: Record<string, string> = {};
    let ok = true;
    for (let i = 0; i < ps.length; i++) {
      if (ps[i].startsWith(':')) found[ps[i].slice(1)] = decodeURIComponent(segs[i]);
      else if (ps[i] !== segs[i]) {
        ok = false;
        break;
      }
    }
    if (ok) return { name: pattern, params: { ...params, ...found } };
  }
  return null;
}

let pending: { href: Href; mode: 'push' | 'replace' } | null = null;

function routeExists(name: string) {
  return navigationRef.getRootState()?.routeNames?.includes(name) ?? false;
}

function run(href: Href, mode: 'push' | 'replace') {
  if (!navigationRef.isReady()) {
    pending = { href, mode };
    return;
  }
  const t = resolveHref(href);
  if (!t || !routeExists(t.name)) return;
  const isTab = !!TAB_GROUPS[t.name];
  if (mode === 'replace') navigationRef.dispatch(StackActions.replace(t.name, t.params));
  else if (isTab) navigationRef.dispatch(CommonActions.navigate({ name: t.name, params: t.params }));
  else navigationRef.dispatch(StackActions.push(t.name, t.params));
}

/** Call from NavigationContainer `onReady` to flush navigation requested before mount (e.g. a notification tap). */
export function flushPendingNavigation() {
  if (pending && navigationRef.isReady()) {
    const p = pending;
    pending = null;
    run(p.href, p.mode);
  }
}

/**
 * Replace the whole stack in one step (one navigation event instead of several back-to-back pushes, which
 * React Navigation warns about while a transition is still running). Unknown hrefs are skipped.
 */
function resetTo(hrefs: Href[]) {
  if (!navigationRef.isReady()) return;
  const routes = hrefs.map(resolveHref).filter((t): t is Target => !!t && routeExists(t.name));
  if (routes.length) navigationRef.dispatch(CommonActions.reset({ index: routes.length - 1, routes }));
}

export const router = {
  resetTo,
  push: (href: Href) => run(href, 'push'),
  replace: (href: Href) => run(href, 'replace'),
  back: () => {
    if (navigationRef.isReady() && navigationRef.canGoBack()) navigationRef.goBack();
  },
  canGoBack: () => navigationRef.isReady() && navigationRef.canGoBack(),
};

/** Route params as strings (query string + path params). */
export function useParams<T extends Record<string, string | undefined> = Record<string, string | undefined>>(): T {
  const route = useRoute();
  return (route.params ?? {}) as T;
}

/** Declarative redirect (replaces the current route). */
export function Redirect({ href }: { href: Href }) {
  useEffect(() => {
    const id = requestAnimationFrame(() => router.replace(href));
    return () => cancelAnimationFrame(id);
  }, [href]);
  return null;
}
