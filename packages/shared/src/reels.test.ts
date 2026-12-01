import { describe, expect, it } from 'vitest';
import { parseReelUrl, reelEmbedUrl, reelThumbUrl } from './reels';

describe('parseReelUrl', () => {
  it.each([
    ['https://www.youtube.com/shorts/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://youtube.com/shorts/dQw4w9WgXcQ?si=abc123', 'dQw4w9WgXcQ'],
    ['https://m.youtube.com/watch?v=dQw4w9WgXcQ&t=10s', 'dQw4w9WgXcQ'],
    ['https://youtu.be/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['youtu.be/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://www.youtube.com/embed/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['  https://www.youtube.com/live/dQw4w9WgXcQ  ', 'dQw4w9WgXcQ'],
  ])('YouTube %s', (url, id) => {
    expect(parseReelUrl(url)).toEqual({ provider: 'YOUTUBE', videoId: id, url: `https://www.youtube.com/shorts/${id}` });
  });

  it.each([
    ['https://www.instagram.com/reel/C1a2B3c4D5e/', 'C1a2B3c4D5e'],
    ['https://instagram.com/reels/C1a2B3c4D5e?igsh=xyz', 'C1a2B3c4D5e'],
    ['https://www.instagram.com/p/C1a2B3c4D5e/', 'C1a2B3c4D5e'],
    ['instagram.com/tv/C1a2B3c4D5e', 'C1a2B3c4D5e'],
  ])('Instagram %s', (url, code) => {
    expect(parseReelUrl(url)).toEqual({ provider: 'INSTAGRAM', videoId: code, url: `https://www.instagram.com/reel/${code}/` });
  });

  it('Facebook reel, watch, page video and fb.watch links', () => {
    expect(parseReelUrl('https://www.facebook.com/reel/1234567890123')).toEqual({ provider: 'FACEBOOK', videoId: '1234567890123', url: 'https://www.facebook.com/reel/1234567890123' });
    expect(parseReelUrl('https://m.facebook.com/watch/?v=987654321098')).toEqual({ provider: 'FACEBOOK', videoId: '987654321098', url: 'https://www.facebook.com/watch/?v=987654321098' });
    expect(parseReelUrl('https://www.facebook.com/ClassicCuts/videos/5550001112223/')).toEqual({
      provider: 'FACEBOOK',
      videoId: '5550001112223',
      url: 'https://www.facebook.com/ClassicCuts/videos/5550001112223/',
    });
    expect(parseReelUrl('https://fb.watch/abCD12_x/')).toEqual({ provider: 'FACEBOOK', videoId: 'abCD12_x', url: 'https://fb.watch/abCD12_x/' });
  });

  it.each([
    '',
    'not a link',
    'https://www.youtube.com/@ClassicCuts',
    'https://www.youtube.com/watch?v=short',
    'https://www.youtube.com/feed/shorts',
    'https://www.instagram.com/classiccuts/',
    'https://www.instagram.com/reels/',
    'https://www.facebook.com/ClassicCuts',
    'https://www.facebook.com/reel/',
    'https://evil.example.com/shorts/dQw4w9WgXcQ',
    'https://youtube.com.evil.example/shorts/dQw4w9WgXcQ',
    'javascript:alert(1)',
    'ftp://youtube.com/shorts/dQw4w9WgXcQ',
    'https://user@youtube.com/shorts/dQw4w9WgXcQ',
    'https://youtube.com:8443/shorts/dQw4w9WgXcQ',
  ])('rejects %j', (url) => {
    expect(parseReelUrl(url)).toBeNull();
  });
});

describe('reel players', () => {
  it('embed and thumbnail urls', () => {
    const yt = parseReelUrl('https://youtu.be/dQw4w9WgXcQ')!;
    expect(reelEmbedUrl(yt)).toBe('https://www.youtube.com/embed/dQw4w9WgXcQ?playsinline=1&autoplay=1&rel=0&modestbranding=1');
    expect(reelThumbUrl(yt)).toBe('https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');
    const ig = parseReelUrl('https://www.instagram.com/reel/C1a2B3c4D5e/')!;
    expect(reelEmbedUrl(ig)).toBe('https://www.instagram.com/reel/C1a2B3c4D5e/embed/');
    expect(reelThumbUrl(ig)).toBeNull();
    const fb = parseReelUrl('https://www.facebook.com/reel/1234567890123')!;
    expect(reelEmbedUrl(fb)).toBe('https://www.facebook.com/plugins/video.php?href=https%3A%2F%2Fwww.facebook.com%2Freel%2F1234567890123&show_text=false&autoplay=true&mute=false');
  });
});
