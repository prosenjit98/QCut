'use client';

import { useEffect, useRef, useState } from 'react';
import { GOOGLE_MAPS_KEY } from '@/lib/env';
import { coords } from '@/lib/format';
import { Icon } from './icons';

/* Minimal typing for the bits of the Maps JavaScript API we use (no @types/google.maps dependency). */
interface GMaps {
  maps: {
    Map: new (el: HTMLElement, opts: Record<string, unknown>) => { setCenter(p: LatLngLiteral): void };
    Marker: new (opts: Record<string, unknown>) => { setMap(m: unknown): void };
    Circle: new (opts: Record<string, unknown>) => { setMap(m: unknown): void };
  };
}
interface LatLngLiteral {
  lat: number;
  lng: number;
}
declare global {
  interface Window {
    google?: GMaps;
    __qcutMapsReady?: () => void;
  }
}

let loader: Promise<GMaps> | null = null;
/** Load the Maps JavaScript API once (MAP-01: Dynamic Maps only; no Places/Geocoding in v1). */
function loadMaps(key: string): Promise<GMaps> {
  if (window.google?.maps?.Map) return Promise.resolve(window.google);
  loader ??= new Promise<GMaps>((resolve, reject) => {
    window.__qcutMapsReady = () => (window.google ? resolve(window.google) : reject(new Error('Maps failed to initialise')));
    const s = document.createElement('script');
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&v=weekly&loading=async&callback=__qcutMapsReady`;
    s.async = true;
    s.onerror = () => {
      loader = null;
      reject(new Error('Could not load Google Maps'));
    };
    document.head.appendChild(s);
  });
  return loader;
}

function Fallback({ lat, lng, reason }: { lat: number; lng: number; reason: string }) {
  return (
    <div className="flex h-full min-h-[220px] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-slate-300 bg-mint p-6 text-center">
      <Icon name="pin" className="h-7 w-7 text-teal-deep" />
      <div className="font-mono text-sm font-semibold text-navy-900">{coords(lat, lng)}</div>
      <p className="max-w-sm text-xs text-muted">{reason}</p>
      <a
        className="text-xs font-semibold text-teal-deep underline underline-offset-4"
        href={`https://www.google.com/maps/search/?api=1&query=${lat},${lng}`}
        target="_blank"
        rel="noreferrer"
      >
        Open in Google Maps
      </a>
    </div>
  );
}

/**
 * Salon pin on a Google Map. Without `NEXT_PUBLIC_GOOGLE_MAPS_WEB_KEY` (or if the script fails) it degrades to the
 * coordinates plus an "add a Maps key" note, never breaking the page.
 */
export function PinMap({ lat, lng, accuracyM, height = 260 }: { lat: number | null | undefined; lng: number | null | undefined; accuracyM?: number | null; height?: number }) {
  const el = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const has = typeof lat === 'number' && typeof lng === 'number';

  useEffect(() => {
    if (!has || !GOOGLE_MAPS_KEY || !el.current) return;
    let cancelled = false;
    const parts: { setMap(m: unknown): void }[] = [];
    loadMaps(GOOGLE_MAPS_KEY)
      .then((g) => {
        if (cancelled || !el.current) return;
        const center = { lat: lat!, lng: lng! };
        const map = new g.maps.Map(el.current, { center, zoom: 17, mapTypeControl: false, streetViewControl: false, fullscreenControl: true, clickableIcons: false });
        parts.push(new g.maps.Marker({ position: center, map }));
        if (accuracyM && accuracyM > 0)
          parts.push(new g.maps.Circle({ center, radius: accuracyM, map, strokeColor: '#0A766C', strokeOpacity: 0.8, strokeWeight: 1, fillColor: '#14B8A6', fillOpacity: 0.12 }));
      })
      .catch((e: Error) => !cancelled && setFailed(e.message));
    return () => {
      cancelled = true;
      parts.forEach((p) => p.setMap(null));
    };
  }, [has, lat, lng, accuracyM]);

  if (!has)
    return (
      <div className="flex min-h-[160px] items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-6 text-sm text-muted" style={{ height }}>
        No on-site pin captured yet.
      </div>
    );
  if (!GOOGLE_MAPS_KEY)
    return (
      <div style={{ height }}>
        <Fallback lat={lat} lng={lng} reason="Add a Maps key (NEXT_PUBLIC_GOOGLE_MAPS_WEB_KEY, Maps JavaScript API, referrer-restricted) to see the pin on a map." />
      </div>
    );
  if (failed)
    return (
      <div style={{ height }}>
        <Fallback lat={lat} lng={lng} reason={`${failed}. Check the Maps key and its referrer restriction.`} />
      </div>
    );
  return (
    <div className="overflow-hidden rounded-2xl border border-line">
      <div ref={el} style={{ height }} role="img" aria-label={`Map pin at ${coords(lat, lng)}`} />
      <div className="flex items-center justify-between gap-2 border-t border-line bg-slate-50 px-3 py-1.5 text-[11px] text-muted">
        <span className="font-mono">{coords(lat, lng)}</span>
        {accuracyM ? <span>± {Math.round(accuracyM)} m</span> : null}
      </div>
    </div>
  );
}
