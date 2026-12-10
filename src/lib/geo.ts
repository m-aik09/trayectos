export interface Punto {
  lat: number;
  lng: number;
}

/** Caja geográfica: [sur, oeste, norte, este]. */
export type Caja = [number, number, number, number];

const RADIO_TIERRA_KM = 6371;

/** Distancia en línea recta entre dos puntos (km). */
export function distanciaKm(a: Punto, b: Punto): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * RADIO_TIERRA_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function centro(puntos: Punto[]): Punto {
  const n = puntos.length || 1;
  return {
    lat: puntos.reduce((s, p) => s + p.lat, 0) / n,
    lng: puntos.reduce((s, p) => s + p.lng, 0) / n,
  };
}

export function dentroDeCaja(p: Punto, [s, o, n, e]: Caja, margenGrados = 0): boolean {
  return p.lat >= s - margenGrados && p.lat <= n + margenGrados && p.lng >= o - margenGrados && p.lng <= e + margenGrados;
}

export function centroCaja([s, o, n, e]: Caja): Punto {
  return { lat: (s + n) / 2, lng: (o + e) / 2 };
}

/** Las calles dan más vueltas que la línea recta: factor aproximado para estimar km reales en ciudad. */
export const FACTOR_CALLES = 1.35;
