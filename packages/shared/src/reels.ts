/**
 * Reels while you wait: short videos customers can watch on My Queue. Only individual public videos are embedded,
 * in the provider's own player (YouTube iframe, Instagram / Facebook embed pages). Provider feeds are never shown:
 * there is no sanctioned way to embed them, and scraping breaks their terms.
 */

export const REEL_PROVIDERS = ['YOUTUBE', 'INSTAGRAM', 'FACEBOOK'] as const;
export type ReelProvider = (typeof REEL_PROVIDERS)[number];

export interface ParsedReel {
  provider: ReelProvider;
  /** YouTube video id, Instagram shortcode, or Facebook video id / fb.watch code. */
  videoId: string;
  /** Canonical https link (what we store and what "Open in app" opens). */
  url: string;
}

const YT_ID = /^[A-Za-z0-9_-]{11}$/;
const IG_CODE = /^[A-Za-z0-9_-]{5,40}$/;
const FB_ID = /^\d{5,25}$/;
const FB_SHORT = /^[A-Za-z0-9_-]{4,20}$/;

interface Link {
  host: string;
  path: string;
  query: Record<string, string>;
}

/**
 * Minimal http(s) link splitter. Deliberately not `URL`: the shared package has no DOM / Node types, and React
 * Native's URL polyfill does not implement `hostname` or `searchParams`. Credentials, ports and other schemes are refused.
 */
function splitLink(raw: string): Link | null {
  let text = raw.trim();
  if (!text || /\s/.test(text)) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(text)) text = `https://${text}`;
  const m = /^https?:\/\/([^/?#]+)([^?#]*)(?:\?([^#]*))?(?:#.*)?$/i.exec(text);
  if (!m) return null;
  const authority = m[1]!.toLowerCase();
  if (!/^[a-z0-9.-]+$/.test(authority)) return null;
  const query: Record<string, string> = {};
  for (const pair of (m[3] ?? '').split('&')) {
    if (!pair) continue;
    const i = pair.indexOf('=');
    const k = i < 0 ? pair : pair.slice(0, i);
    if (!(k in query)) query[k] = i < 0 ? '' : pair.slice(i + 1);
  }
  return { host: authority.replace(/^(www|m|mobile|web)\./, ''), path: m[2] ?? '', query };
}

/**
 * Parse a pasted reel link into provider + id, or null when it is not a supported public video link.
 * YouTube: /shorts/ID, /watch?v=ID, /embed/ID, /live/ID, youtu.be/ID. Instagram: /reel/CODE, /reels/CODE, /p/CODE, /tv/CODE.
 * Facebook: /reel/ID, /watch?v=ID, /<page>/videos/ID, fb.watch/CODE.
 */
export function parseReelUrl(raw: string): ParsedReel | null {
  const u = splitLink(raw);
  if (!u) return null;
  const host = u.host;
  const parts = u.path.split('/').filter(Boolean);

  if (host === 'youtu.be' || host === 'youtube.com' || host === 'youtube-nocookie.com' || host === 'music.youtube.com') {
    let id: string | null = null;
    if (host === 'youtu.be') id = parts[0] ?? null;
    else if (parts[0] === 'watch') id = u.query.v ?? null;
    else if (['shorts', 'embed', 'live', 'v'].includes(parts[0] ?? '')) id = parts[1] ?? null;
    if (!id || !YT_ID.test(id)) return null;
    return { provider: 'YOUTUBE', videoId: id, url: `https://www.youtube.com/shorts/${id}` };
  }

  if (host === 'instagram.com' || host === 'instagr.am') {
    const kind = parts[0];
    const code = parts[1];
    if (!kind || !code || !['reel', 'reels', 'p', 'tv'].includes(kind) || !IG_CODE.test(code)) return null;
    return { provider: 'INSTAGRAM', videoId: code, url: `https://www.instagram.com/reel/${code}/` };
  }

  if (host === 'fb.watch') {
    const code = parts[0];
    if (!code || !FB_SHORT.test(code)) return null;
    return { provider: 'FACEBOOK', videoId: code, url: `https://fb.watch/${code}/` };
  }
  if (host === 'facebook.com' || host === 'fb.com') {
    if (parts[0] === 'reel' && parts[1] && FB_ID.test(parts[1])) return { provider: 'FACEBOOK', videoId: parts[1], url: `https://www.facebook.com/reel/${parts[1]}` };
    if (parts[0] === 'watch') {
      const v = u.query.v;
      if (v && FB_ID.test(v)) return { provider: 'FACEBOOK', videoId: v, url: `https://www.facebook.com/watch/?v=${v}` };
      return null;
    }
    const vi = parts.indexOf('videos');
    if (vi >= 1 && parts[vi + 1] && FB_ID.test(parts[vi + 1]!)) {
      const id = parts[vi + 1]!;
      return { provider: 'FACEBOOK', videoId: id, url: `https://www.facebook.com/${parts.slice(0, vi).join('/')}/videos/${id}/` };
    }
    return null;
  }
  return null;
}

/** The provider's own embeddable player for one reel (loaded in a WebView / iframe). */
export function reelEmbedUrl(r: { provider: ReelProvider; videoId: string; url: string }): string {
  switch (r.provider) {
    case 'YOUTUBE':
      return `https://www.youtube.com/embed/${r.videoId}?playsinline=1&autoplay=1&rel=0&modestbranding=1`;
    case 'INSTAGRAM':
      return `https://www.instagram.com/reel/${r.videoId}/embed/`;
    case 'FACEBOOK':
      return `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(r.url)}&show_text=false&autoplay=true&mute=false`;
  }
}

/** Still image for the reel card. Only YouTube serves one without an API key; others get a branded card. */
export function reelThumbUrl(r: { provider: ReelProvider; videoId: string }): string | null {
  return r.provider === 'YOUTUBE' ? `https://i.ytimg.com/vi/${r.videoId}/hqdefault.jpg` : null;
}

/** Hosts a reel player may navigate within; anything else opens outside the app. */
export const REEL_PLAYER_HOSTS = [
  'youtube.com',
  'youtube-nocookie.com',
  'googlevideo.com',
  'ytimg.com',
  'google.com',
  'gstatic.com',
  'doubleclick.net',
  'instagram.com',
  'cdninstagram.com',
  'facebook.com',
  'fbcdn.net',
  'fb.watch',
] as const;
