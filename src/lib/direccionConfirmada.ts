import type { Punto } from './geo';

/**
 * Lo que el cliente confirma (normalmente por WhatsApp) cuando la dirección del archivo falla:
 * otra dirección escrita, coordenadas o un enlace de Google Maps / WhatsApp con su ubicación.
 */
export type DireccionConfirmada =
  | { tipo: 'coordenadas'; punto: Punto }
  | { tipo: 'enlace'; url: string }
  | { tipo: 'direccion'; texto: string };

/** Caja amplia alrededor de Colombia: sirve para detectar coordenadas invertidas o equivocadas. */
export function enColombia(p: Punto): boolean {
  return p.lat >= -4.5 && p.lat <= 13.5 && p.lng >= -82 && p.lng <= -66.5;
}

function punto(lat: number, lng: number): Punto | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  // Algunas apps escriben primero la longitud: si al revés cae en Colombia, se voltean.
  if (!enColombia({ lat, lng }) && enColombia({ lat: lng, lng: lat })) [lat, lng] = [lng, lat];
  return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
}

const numero = (s: string) => Number(s.replace('−', '-'));

/** Texto de un enlace sin códigos de URL (%2C → ",", + → espacio). */
function decodificar(texto: string): string {
  try {
    return decodeURIComponent(texto.replace(/\+(?=[\d\s-])/g, ' '));
  } catch {
    return texto;
  }
}

/**
 * Busca coordenadas en un texto o enlace. Acepta:
 *  - "6.244203, -75.581211" (lo que copia Google Maps al tocar un punto)
 *  - enlaces con ?q=, ?query=, ll=, destination=, @lat,lng o !3d…!4d… (Google Maps, WhatsApp, Waze)
 *  - "geo:6.24,-75.58"
 *  - grados, minutos y segundos: 6°14'39.1"N 75°34'52.3"W (también O de oeste)
 */
export function extraerCoordenadas(texto: string): Punto | null {
  const t = decodificar(texto);

  // Enlace de un lugar de Google Maps: el punto exacto va en !3d…!4d… (la @ es solo el centro de la vista).
  const lugar = /!3d(-?\d{1,3}\.\d+)!4d(-?\d{1,3}\.\d+)/.exec(t);
  if (lugar) return punto(Number(lugar[1]), Number(lugar[2]));

  const gms =
    /(\d{1,2})\s*°\s*(\d{1,2})\s*['′]\s*(\d{1,2}(?:[.,]\d+)?)\s*(?:["″]|'')?\s*([NS])[\s,;]*(\d{1,3})\s*°\s*(\d{1,2})\s*['′]\s*(\d{1,2}(?:[.,]\d+)?)\s*(?:["″]|'')?\s*([EOW])/i.exec(
      t,
    );
  if (gms) {
    const grados = (g: string, m: string, s: string) => Number(g) + Number(m) / 60 + Number(s.replace(',', '.')) / 3600;
    const lat = grados(gms[1], gms[2], gms[3]) * (/s/i.test(gms[4]) ? -1 : 1);
    const lng = grados(gms[5], gms[6], gms[7]) * (/[ow]/i.test(gms[8]) ? -1 : 1);
    return punto(lat, lng);
  }

  // "6.2442° N, 75.5812° W"
  const hemisferio = /(\d{1,2}\.\d+)\s*°?\s*([NS])[\s,;]+(\d{1,3}\.\d+)\s*°?\s*([EOW])/i.exec(t);
  if (hemisferio) {
    return punto(
      Number(hemisferio[1]) * (/s/i.test(hemisferio[2]) ? -1 : 1),
      Number(hemisferio[3]) * (/[ow]/i.test(hemisferio[4]) ? -1 : 1),
    );
  }

  // Par decimal: exige decimales para no confundir una dirección ("Calle 10, 20") con coordenadas.
  const par = /(?<![\d.])([-−]?\d{1,3}\.\d{3,})\s*[,;\s]\s*([-−]?\d{1,3}\.\d{3,})(?![\d.])/.exec(t);
  if (par) return punto(numero(par[1]), numero(par[2]));

  return null;
}

const ENLACE = /https?:\/\/\S+/i;

/** Interpreta lo que se escribió o pegó en la casilla de dirección confirmada. */
export function interpretarConfirmada(texto: string | undefined): DireccionConfirmada | null {
  const t = (texto ?? '').trim();
  if (!t) return null;
  const p = extraerCoordenadas(t);
  if (p) return { tipo: 'coordenadas', punto: p };
  const enlace = ENLACE.exec(t);
  // Un enlace corto (maps.app.goo.gl) no trae las coordenadas: solo se puede abrir.
  if (enlace) return { tipo: 'enlace', url: enlace[0] };
  return { tipo: 'direccion', texto: t };
}

/** Dirección que hay que buscar en el mapa: la confirmada si es texto, si no la del archivo. */
export function direccionAUbicar(p: { direccion: string; direccionConfirmada?: string }): string {
  const c = interpretarConfirmada(p.direccionConfirmada);
  return c?.tipo === 'direccion' ? c.texto : p.direccion;
}

export function textoCoordenadas(p: Punto): string {
  return `${p.lat.toFixed(6)}, ${p.lng.toFixed(6)}`;
}

/** Forma corta para reportes: la dirección, las coordenadas o el enlace. */
export function describirConfirmada(texto: string | undefined): string {
  const c = interpretarConfirmada(texto);
  if (!c) return '';
  if (c.tipo === 'coordenadas') return `Ubicación del cliente (${textoCoordenadas(c.punto)})`;
  if (c.tipo === 'enlace') return `Ubicación del cliente: ${c.url}`;
  return c.texto;
}
