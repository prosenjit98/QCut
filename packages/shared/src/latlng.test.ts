import { describe, expect, it } from 'vitest';
import { inIndia, parseLatLng } from './geo';
import { infoSalonInputSchema } from './schemas';

describe('parseLatLng (info-only salons: no geocoding)', () => {
  it.each([
    ['22.5176, 88.3639', { lat: 22.5176, lng: 88.3639 }],
    ['22.5176 88.3639', { lat: 22.5176, lng: 88.3639 }],
    ['https://www.google.com/maps/place/Classic+Cuts/@22.5176123,88.3639456,17z/data=!3m1', { lat: 22.517612, lng: 88.363946 }],
    ['https://www.google.com/maps/place/X/data=!4m6!3m5!1s0x0:0x0!8m2!3d22.5176!4d88.3639', { lat: 22.5176, lng: 88.3639 }],
    ['https://maps.google.com/?q=22.5176,88.3639', { lat: 22.5176, lng: 88.3639 }],
    ['https://www.google.com/maps/search/?api=1&query=22.5176%2C88.3639', { lat: 22.5176, lng: 88.3639 }],
    ['https://maps.google.com/?ll=22.5176,88.3639&z=16', { lat: 22.5176, lng: 88.3639 }],
  ])('%s', (text, want) => {
    expect(parseLatLng(text)).toEqual(want);
  });
  it.each(['', 'Gariahat, Kolkata', 'https://maps.app.goo.gl/AbCdEf123', '95, 200', 'abc, def'])('no point in %j', (text) => {
    expect(parseLatLng(text)).toBeNull();
  });
  it('India box', () => {
    expect(inIndia({ lat: 22.5, lng: 88.3 })).toBe(true);
    expect(inIndia({ lat: 51.5, lng: -0.1 })).toBe(false);
  });
});

describe('infoSalonInputSchema', () => {
  it('accepts a minimal row and normalises the phone', () => {
    const r = infoSalonInputSchema.parse({ name: ' Gariahat Gents ', type: 'MALE', address: '12 Rash Behari Ave, Kolkata', lat: 22.52, lng: 88.36, phone: '98301 23456' });
    expect(r.name).toBe('Gariahat Gents');
    expect(r.phone).toBe('+919830123456');
  });
  it('rejects points outside India and bad types', () => {
    expect(infoSalonInputSchema.safeParse({ name: 'X Salon', type: 'MALE', address: 'Somewhere far', lat: 51.5, lng: -0.1 }).success).toBe(false);
    expect(infoSalonInputSchema.safeParse({ name: 'X Salon', type: 'SPA', address: 'Somewhere near', lat: 22.5, lng: 88.3 }).success).toBe(false);
  });
});
