/**
 * Ubicar direcciones colombianas en el mapa con Nominatim (OpenStreetMap), gratis y sin clave:
 *  1. Se busca la placa exacta ("34B-56 Calle 12A Sur").
 *  2. Si el mapa no tiene esa placa, se usa la esquina que indica la propia dirección:
 *     "Calle 12A # 34B-56" está sobre la Calle 12A a pocos metros de la Carrera 34B.
 *     Se piden las formas de las dos vías y se calcula dónde se cruzan.
 *  3. Si no, la calle; y en último caso el centro del barrio o municipio.
 * Respeta el límite de uso de Nominatim: 1 consulta por segundo.
 */
import { centroCaja, dentroDeCaja, distanciaKm, type Caja, type Punto } from './geo';
import type { NucleoDireccion } from './direccion';

export type Precision = 'gps' | 'cliente' | 'manual' | 'exacta' | 'cruce' | 'calle' | 'zona' | 'no_encontrada';

export const PRECISIONES: Record<Precision, { etiqueta: string; detalle: string }> = {
  gps: { etiqueta: 'GPS en la puerta', detalle: 'Guardada con el GPS en una entrega' },
  cliente: { etiqueta: 'Enviada por el cliente', detalle: 'Ubicación que compartió el cliente (Maps o WhatsApp)' },
  manual: { etiqueta: 'Corregida a mano', detalle: 'Ubicada a mano en el mapa' },
  exacta: { etiqueta: 'Exacta', detalle: 'Placa encontrada en el mapa' },
  cruce: { etiqueta: 'Esquina', detalle: 'Esquina de la dirección (a pocos metros)' },
  calle: { etiqueta: 'Calle', detalle: 'Solo se encontró la calle' },
  zona: { etiqueta: 'Barrio / municipio', detalle: 'Muy aproximada: centro de la zona' },
  no_encontrada: { etiqueta: 'Sin ubicar', detalle: 'No se encontró en el mapa' },
};

/** Precisiones con las que Waze puede ir directo a las coordenadas. */
export function esPrecisa(p?: Precision): boolean {
  return p === 'gps' || p === 'cliente' || p === 'manual' || p === 'exacta';
}

/** Precisiones que vale la pena guardar para no volver a buscar. */
export function esReutilizable(p?: Precision): boolean {
  return p === 'gps' || p === 'manual' || p === 'exacta' || p === 'cruce' || p === 'calle';
}

// ---------- Nombres de vías ----------

const TIPOS_CALLE = 'calle|cl|cll|diagonal|dg|avenida calle|ac';
const TIPOS_CARRERA = 'carrera|cra|kra|kr|cr|transversal|tv|tr|avenida carrera|ak';

const TIPOS_OSM: Record<string, string> = {
  cl: 'calle|cl|cll',
  kr: 'carrera|cra|kra|kr|cr',
  dg: 'diagonal|dg',
  tv: 'transversal|tv|tr',
  av: 'avenida|av',
  ac: 'avenida calle|calle|ac',
  ak: 'avenida carrera|carrera|ak',
  cq: 'circular|cq',
};

function esFamiliaCalle(tipo: string) {
  return tipo === 'cl' || tipo === 'dg' || tipo === 'ac';
}
function esFamiliaCarrera(tipo: string) {
  return tipo === 'kr' || tipo === 'tv' || tipo === 'ak';
}

function patronNumero(v: string): string {
  const m = /^(\d+)([a-z]{0,2}?)(bis)?([a-z]?)$/.exec(v);
  if (!m) return v;
  let p = m[1];
  if (m[2]) p += ` ?${m[2]}`;
  if (m[3]) p += ' ?bis';
  if (m[4]) p += ` ?${m[4]}`;
  return p;
}

/** Patrón (sin distinguir mayúsculas) para el nombre de una vía en el mapa: "Calle 12A Sur", "CL 12 A"… */
export function patronVia(tipos: string, numero: string): string {
  return `^(${tipos})[.]? ?${patronNumero(numero)}( sur| este)?$`;
}

export function patronesCruce(n: NucleoDireccion): { principal: string; cruce: string } {
  const principal = patronVia(TIPOS_OSM[n.tipo] ?? n.tipo, n.via);
  const tiposCruce = esFamiliaCalle(n.tipo)
    ? TIPOS_CARRERA
    : esFamiliaCarrera(n.tipo)
      ? TIPOS_CALLE
      : `${TIPOS_CALLE}|${TIPOS_CARRERA}`;
  return { principal, cruce: patronVia(tiposCruce, n.cruce) };
}

/** Nombre de la vía que cruza, para buscarla: en "Carrera 45 # 70 Sur - 10" es "Calle 70 Sur". */
export function nombreCruce(n: NucleoDireccion): string {
  const numero = n.cruce.replace(/^(\d+)/, '$1 ').replace(/bis/, ' Bis ').replace(/\s+/g, ' ').trim().toUpperCase();
  const legible = numero.replace(/^(\d+) ([A-Z]{1,2})$/, '$1$2').replace(' BIS', ' Bis');
  if (esFamiliaCalle(n.tipo)) return `Carrera ${legible}`;
  // La vía principal es carrera: la que cruza es una calle, y es ella la que lleva el "Sur".
  const sur = n.sur && !/ Sur$/.test(n.nombreVia);
  return `Calle ${legible}${sur ? ' Sur' : ''}`;
}

// ---------- Geometría: dónde se cruzan dos vías ----------

type Linea = Punto[];

/** Convierte la geometría GeoJSON de Nominatim en líneas [{lat,lng}]. */
export function lineasDeGeojson(g: { type: string; coordinates: unknown } | undefined): Linea[] {
  if (!g) return [];
  const linea = (cs: number[][]) => cs.map(([lng, lat]) => ({ lat, lng }));
  switch (g.type) {
    case 'Point':
      return [linea([g.coordinates as number[]])];
    case 'LineString':
      return [linea(g.coordinates as number[][])];
    case 'MultiLineString':
    case 'Polygon':
      return (g.coordinates as number[][][]).map(linea);
    case 'MultiPolygon':
      return (g.coordinates as number[][][][]).flat().map(linea);
    default:
      return [];
  }
}

/** Punto más cercano entre dos conjuntos de líneas (o su cruce exacto). */
export function puntoDeCruce(a: Linea[], b: Linea[]): { punto: Punto; distanciaKm: number } | null {
  const todos = [...a, ...b].flat();
  if (!a.length || !b.length || !todos.length) return null;
  // Proyección plana local (km): suficiente para distancias dentro de una ciudad.
  const lat0 = (todos.reduce((s, p) => s + p.lat, 0) / todos.length) * (Math.PI / 180);
  const kx = 111.32 * Math.cos(lat0);
  const ky = 110.57;
  const xy = (p: Punto) => ({ x: p.lng * kx, y: p.lat * ky });
  const aPunto = (q: { x: number; y: number }): Punto => ({ lat: q.y / ky, lng: q.x / kx });

  type V = { x: number; y: number };
  const masCercanoEnSegmento = (p: V, s1: V, s2: V): V => {
    const dx = s2.x - s1.x;
    const dy = s2.y - s1.y;
    const l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((p.x - s1.x) * dx + (p.y - s1.y) * dy) / l2)) : 0;
    return { x: s1.x + t * dx, y: s1.y + t * dy };
  };
  const dist = (p: V, q: V) => Math.hypot(p.x - q.x, p.y - q.y);

  const segmentos = (lineas: Linea[]) =>
    lineas.flatMap((l) => {
      const v = l.map(xy);
      return v.length === 1 ? [[v[0], v[0]] as [V, V]] : v.slice(1).map((q, i) => [v[i], q] as [V, V]);
    });

  let mejor = { d: Infinity, p: { x: 0, y: 0 } as V };
  for (const [p1, p2] of segmentos(a)) {
    for (const [q1, q2] of segmentos(b)) {
      // ¿Se cortan?
      const r = { x: p2.x - p1.x, y: p2.y - p1.y };
      const s = { x: q2.x - q1.x, y: q2.y - q1.y };
      const den = r.x * s.y - r.y * s.x;
      if (den !== 0) {
        const t = ((q1.x - p1.x) * s.y - (q1.y - p1.y) * s.x) / den;
        const u = ((q1.x - p1.x) * r.y - (q1.y - p1.y) * r.x) / den;
        if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
          return { punto: aPunto({ x: p1.x + t * r.x, y: p1.y + t * r.y }), distanciaKm: 0 };
        }
      }
      // Si no se cortan: los extremos más cercanos al otro segmento.
      for (const [p, s1, s2] of [
        [p1, q1, q2],
        [p2, q1, q2],
        [q1, p1, p2],
        [q2, p1, p2],
      ] as [V, V, V][]) {
        const c = masCercanoEnSegmento(p, s1, s2);
        const d = dist(p, c);
        if (d < mejor.d) mejor = { d, p: { x: (p.x + c.x) / 2, y: (p.y + c.y) / 2 } };
      }
    }
  }
  return { punto: aPunto(mejor.p), distanciaKm: mejor.d };
}

// ---------- Nominatim ----------

export interface ResultadoNominatim {
  lat: string;
  lon: string;
  place_rank: number;
  boundingbox: [string, string, string, string]; // [sur, norte, oeste, este]
  name?: string;
  category?: string;
  type?: string;
  display_name?: string;
  geojson?: { type: string; coordinates: unknown };
}

export function cajaDeNominatim(r: ResultadoNominatim): Caja {
  const [s, n, o, e] = r.boundingbox.map(Number);
  return [s, o, n, e];
}

function puntoDe(r: ResultadoNominatim): Punto {
  return { lat: Number(r.lat), lng: Number(r.lon) };
}

/** Resultados dentro de la zona (si se conoce). */
export function enZona(resultados: ResultadoNominatim[], caja: Caja | null) {
  return resultados.filter((r) => !caja || dentroDeCaja(puntoDe(r), caja, 0.02));
}

/** Tramos de vía cuyo nombre corresponde al patrón (evita que "Calle 45" pase por "Calle 12A"). */
export function tramosDeVia(resultados: ResultadoNominatim[], patron: string): Linea[] {
  const re = new RegExp(patron, 'i');
  return resultados
    .filter((r) => r.place_rank >= 26 && r.place_rank <= 27 && re.test((r.name ?? '').trim()))
    .flatMap((r) => {
      const lineas = lineasDeGeojson(r.geojson);
      return lineas.length ? lineas : [[puntoDe(r)]];
    });
}

// ---------- Llamadas al servicio (con turnos para respetar el límite) ----------

let ultimoUso = 0;

function dormir(ms: number, senal?: AbortSignal) {
  return new Promise<void>((resolver, rechazar) => {
    if (senal?.aborted) return rechazar(new DOMException('Cancelado', 'AbortError'));
    const t = setTimeout(resolver, ms);
    senal?.addEventListener('abort', () => {
      clearTimeout(t);
      rechazar(new DOMException('Cancelado', 'AbortError'));
    });
  });
}

/** Señal que se cancela si el usuario cancela o si el servicio tarda más de `ms`. */
function conLimite(senal: AbortSignal | undefined, ms: number): AbortSignal {
  const limite = AbortSignal.timeout(ms);
  return senal ? AbortSignal.any([senal, limite]) : limite;
}

export async function buscarNominatim(parametros: Record<string, string>, senal?: AbortSignal) {
  const espera = ultimoUso + 1100 - Date.now();
  ultimoUso = Date.now() + Math.max(0, espera);
  if (espera > 0) await dormir(espera, senal);

  const url = new URL('https://nominatim.openstreetmap.org/search');
  url.search = new URLSearchParams({
    format: 'jsonv2',
    countrycodes: 'co',
    'accept-language': 'es',
    ...parametros,
  }).toString();
  const r = await fetch(url, { signal: conLimite(senal, 15_000) });
  if (!r.ok) throw new Error(`Nominatim respondió ${r.status}`);
  return (await r.json()) as ResultadoNominatim[];
}

/** Busca todos los tramos de una vía con su forma (para calcular cruces). */
function buscarVia(street: string, ciudad: string, senal?: AbortSignal) {
  return buscarNominatim(
    {
      street,
      ...(ciudad ? { city: ciudad } : {}),
      country: 'Colombia',
      dedupe: '0',
      limit: '25',
      polygon_geojson: '1',
      polygon_threshold: '0.00005',
    },
    senal,
  );
}

/** Caja del barrio/corregimiento o del municipio, para no confundir calles de otras ciudades. */
export async function buscarCajaLugar(zona: string, ciudad: string, senal?: AbortSignal): Promise<Caja | null> {
  const intentos = [zona && ciudad && zona !== ciudad ? `${zona}, ${ciudad}` : '', ciudad || zona].filter(Boolean);
  for (const q of intentos) {
    const res = await buscarNominatim({ q: `${q}, Colombia`, limit: '5' }, senal);
    const lugar = res.find((r) => r.place_rank >= 8 && r.place_rank <= 22) ?? res[0];
    if (lugar) {
      const [s, o, n, e] = cajaDeNominatim(lugar);
      const m = 0.01; // pequeño margen para calles en el límite
      return [s - m, o - m, n + m, e + m];
    }
  }
  return null;
}

export interface ResultadoUbicacion {
  punto?: Punto;
  precision: Precision;
}

/** Ubica una dirección: placa exacta → esquina → calle → centro de la zona. */
export async function ubicarDireccion(
  direccion: string,
  ciudad: string,
  nucleo: NucleoDireccion | null,
  caja: Caja | null,
  senal?: AbortSignal,
): Promise<ResultadoUbicacion> {
  const atrapar = async <T>(f: () => Promise<T>, siFalla: T): Promise<T> => {
    try {
      return await f();
    } catch (e) {
      if (senal?.aborted) throw e;
      return siFalla;
    }
  };

  if (!nucleo) {
    const res = await atrapar(
      () => buscarNominatim({ q: [direccion, ciudad, 'Colombia'].filter(Boolean).join(', '), limit: '5' }, senal),
      [],
    );
    const validos = enZona(res, caja);
    const exacto = validos.find((r) => r.place_rank >= 29);
    if (exacto) return { punto: puntoDe(exacto), precision: 'exacta' };
    const calle = validos.find((r) => r.place_rank >= 26);
    if (calle) return { punto: puntoDe(calle), precision: 'calle' };
  } else {
    // 1) Placa exacta (si no existe, Nominatim devuelve los tramos de la calle: sirven para el paso 2).
    const principal = enZona(await atrapar(() => buscarVia(`${nucleo.placaLegible} ${nucleo.nombreVia}`, ciudad, senal), []), caja);
    const exacto = principal.find((r) => r.place_rank >= 29);
    if (exacto) return { punto: puntoDe(exacto), precision: 'exacta' };

    const patrones = patronesCruce(nucleo);
    const tramosA = tramosDeVia(principal, patrones.principal);

    // 2) Esquina: dónde se cruza con la otra vía.
    if (tramosA.length) {
      const otra = enZona(await atrapar(() => buscarVia(nombreCruce(nucleo), ciudad, senal), []), caja);
      const tramosB = tramosDeVia(otra, patrones.cruce);
      const cruce = puntoDeCruce(tramosA, tramosB);
      if (cruce && cruce.distanciaKm < 0.15) return { punto: cruce.punto, precision: 'cruce' };
      if (cruce) {
        // No se tocan: el punto de la calle principal más cercano a la otra vía.
        return { punto: puntoMasCercano(tramosA.flat(), cruce.punto), precision: 'calle' };
      }
      return { punto: puntoMasCercano(tramosA.flat(), caja ? centroCaja(caja) : tramosA[0][0]), precision: 'calle' };
    }
  }

  if (caja) return { punto: centroCaja(caja), precision: 'zona' };
  return { precision: 'no_encontrada' };
}

function puntoMasCercano(puntos: Punto[], ref: Punto): Punto {
  return puntos.reduce((a, b) => (distanciaKm(a, ref) <= distanciaKm(b, ref) ? a : b));
}
