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

/** Ubicaciones en la puerta misma (o casi). */
export function esPrecisa(p?: Precision): boolean {
  return p === 'gps' || p === 'cliente' || p === 'manual' || p === 'exacta';
}

/**
 * Precisiones con las que Waze va directo a las coordenadas. Incluye la esquina: queda a pocos metros,
 * mientras que buscando por texto Waze puede escoger una calle con el mismo nombre en otra ciudad.
 */
export function wazeVaDirecto(p?: Precision): boolean {
  return esPrecisa(p) || p === 'cruce';
}

/** La encontró la app buscando en el mapa (no la puso una persona): se puede volver a buscar. */
export function esAutomatica(p?: Precision): boolean {
  return p === 'exacta' || p === 'cruce' || p === 'calle' || p === 'zona' || p === 'no_encontrada';
}

/** Precisiones que vale la pena guardar para no volver a buscar. */
export function esReutilizable(p?: Precision): boolean {
  return p === 'gps' || p === 'manual' || p === 'exacta' || p === 'cruce' || p === 'calle';
}

// ---------- Nombres de vías ----------

const TIPOS_CALLE = 'calle|cl|cll|diagonal|dg|avenida calle|ac';
const TIPOS_CARRERA = 'carrera|cra|kra|kr|cr|transversal|tv|tr|avenida carrera|ak';

const TIPOS_OSM: Record<string, string> = {
  cl: 'calle|cl|cll|avenida calle|ac',
  kr: 'carrera|cra|kra|kr|cr|avenida carrera|ak',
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

/**
 * Punto más cercano entre dos conjuntos de líneas (o su cruce exacto).
 * `ambiguo`: se cruzan en sitios distintos y lejanos (vías con el mismo nombre en otro barrio).
 */
export function puntoDeCruce(a: Linea[], b: Linea[]): { punto: Punto; distanciaKm: number; ambiguo: boolean } | null {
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

  const cortes: Punto[] = [];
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
          cortes.push(aPunto({ x: p1.x + t * r.x, y: p1.y + t * r.y }));
          continue;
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
  if (cortes.length) {
    return { punto: cortes[0], distanciaKm: 0, ambiguo: cortes.some((c) => distanciaKm(c, cortes[0]) > 0.3) };
  }
  return { punto: aPunto(mejor.p), distanciaKm: mejor.d, ambiguo: false };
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
  address?: Record<string, string>;
  /** Todos los nombres del lugar: la Carrera 43A figura como "Avenida El Poblado", con "Carrera 43A" de alterno. */
  namedetails?: Record<string, string> | null;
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

function nombresDe(r: ResultadoNominatim): string[] {
  return [r.name ?? '', ...Object.values(r.namedetails ?? {}).flatMap((v) => v.split(';'))].map((s) => s.trim()).filter(Boolean);
}

/** Tramos de vía con algún nombre que corresponde al patrón (evita que "Calle 45" pase por "Calle 12A"). */
export function tramosDeVia(resultados: ResultadoNominatim[], patron: string): Linea[] {
  const re = new RegExp(patron, 'i');
  return resultados
    .filter((r) => r.place_rank >= 26 && r.place_rank <= 27 && nombresDe(r).some((s) => re.test(s)))
    .flatMap((r) => {
      const lineas = lineasDeGeojson(r.geojson);
      return lineas.length ? lineas : [[puntoDe(r)]];
    });
}

const terminaEnSur = (nombre: string) => / sur$/i.test(nombre.trim());

/**
 * Tramos de la vía distinguiendo "Calle 10" de "Calle 10 Sur", que quedan a kilómetros.
 * Si el mapa solo tiene la otra: cuando a la dirección le faltaba el "Sur" se acepta (en Envigado o
 * Sabaneta suelen omitirlo); cuando la dirección sí dice "Sur", el resultado es dudoso.
 */
export function tramosSegunSur(resultados: ResultadoNominatim[], patron: string, nombreVia: string): { tramos: Linea[]; dudoso: boolean } {
  const sur = terminaEnSur(nombreVia);
  const re = new RegExp(patron, 'i');
  const iguales = tramosDeVia(
    resultados.filter((r) => nombresDe(r).some((s) => re.test(s) && terminaEnSur(s) === sur)),
    patron,
  );
  if (iguales.length) return { tramos: iguales, dudoso: false };
  const otros = tramosDeVia(resultados, patron);
  return { tramos: otros, dudoso: sur && otros.length > 0 };
}

/** ¿El resultado es de verdad la placa pedida (misma vía y mismo número), y no un lugar parecido? */
export function esLaPlaca(r: ResultadoNominatim, n: NucleoDireccion): boolean {
  const soloClave = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '').replace(/sur$/, '');
  const placa = soloClave(r.address?.house_number ?? '');
  const via = r.address?.road ?? '';
  if (r.place_rank < 29 || !placa || !via) return false;
  if (!new RegExp(patronesCruce(n).principal, 'i').test(via.trim())) return false;
  if (terminaEnSur(n.nombreVia) !== terminaEnSur(via)) return false;
  return placa === soloClave(n.placaLegible);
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

async function consultar(servicio: 'search' | 'reverse', parametros: Record<string, string>, senal?: AbortSignal): Promise<unknown> {
  const espera = ultimoUso + 1100 - Date.now();
  ultimoUso = Date.now() + Math.max(0, espera);
  if (espera > 0) await dormir(espera, senal);

  const url = new URL(`https://nominatim.openstreetmap.org/${servicio}`);
  url.search = new URLSearchParams({ format: 'jsonv2', 'accept-language': 'es', ...parametros }).toString();
  const r = await fetch(url, { signal: conLimite(senal, 15_000) });
  if (!r.ok) throw new Error(`Nominatim respondió ${r.status}`);
  return r.json();
}

export async function buscarNominatim(parametros: Record<string, string>, senal?: AbortSignal) {
  return (await consultar('search', { countrycodes: 'co', ...parametros }, senal)) as ResultadoNominatim[];
}

/** Caja que encierra unas líneas, con un margen de unos 400 m. */
export function cajaDeLineas(lineas: Linea[]): Caja {
  const puntos = lineas.flat();
  const lats = puntos.map((p) => p.lat);
  const lngs = puntos.map((p) => p.lng);
  const m = 0.004;
  return [Math.min(...lats) - m, Math.min(...lngs) - m, Math.max(...lats) + m, Math.max(...lngs) + m];
}

/**
 * Busca los tramos de una vía con su forma (para calcular cruces). El servicio entrega máximo 40, y una
 * vía larga (la Carrera 43A va de El Poblado a Popular) tiene más: con `cerca` se piden solo los de esa caja.
 */
function buscarVia(street: string, ciudad: string, senal?: AbortSignal, cerca?: Caja) {
  return buscarNominatim(
    {
      street,
      ...(ciudad ? { city: ciudad } : {}),
      country: 'Colombia',
      dedupe: '0',
      limit: '40',
      ...(cerca ? { viewbox: [cerca[1], cerca[0], cerca[3], cerca[2]].join(','), bounded: '1' } : {}),
      addressdetails: '1',
      namedetails: '1',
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
    const exacto = principal.find((r) => esLaPlaca(r, nucleo));
    if (exacto) return { punto: puntoDe(exacto), precision: 'exacta' };

    const patrones = patronesCruce(nucleo);
    const { tramos: tramosA, dudoso: dudosaA } = tramosSegunSur(principal, patrones.principal, nucleo.nombreVia);

    // 2) Esquina: dónde se cruza con la otra vía.
    if (tramosA.length) {
      const otraVia = nombreCruce(nucleo);
      const buscarCruce = async (cerca?: Caja) =>
        tramosSegunSur(enZona(await atrapar(() => buscarVia(otraVia, ciudad, senal, cerca), []), caja), patrones.cruce, otraVia);
      let { tramos: tramosB, dudoso: dudosaB } = await buscarCruce(cajaDeLineas(tramosA));
      if (!tramosB.length) ({ tramos: tramosB, dudoso: dudosaB } = await buscarCruce());
      let cruce = puntoDeCruce(tramosA, tramosB);
      // Puede faltar el tramo de la vía principal que llega a la esquina: se pide a lo largo de la otra vía y,
      // si no, justo en el punto de ella más cercano (una avenida cambia de nombre por tramos, y el servicio
      // solo entrega los que coinciden mejor dentro de la caja).
      for (const alrededor of [() => tramosB, () => [[puntoMasCercano(tramosB.flat(), cruce!.punto)]]]) {
        if (!cruce || cruce.distanciaKm < 0.15) break;
        const cerca = cajaDeLineas(alrededor());
        const faltantes = await atrapar(() => buscarVia(nucleo.nombreVia, ciudad, senal, cerca), []);
        const extra = tramosSegunSur(enZona(faltantes, caja), patrones.principal, nucleo.nombreVia);
        if (!extra.tramos.length || extra.dudoso !== dudosaA) continue;
        tramosA.push(...extra.tramos);
        cruce = puntoDeCruce(tramosA, tramosB);
      }
      if (cruce && cruce.distanciaKm < 0.15) {
        // Si no es seguro que sea esa esquina, queda como aproximada para que se revise.
        return { punto: cruce.punto, precision: dudosaA || dudosaB || cruce.ambiguo ? 'calle' : 'cruce' };
      }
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

// ---------- Cambiar la ubicación desde el mapa ----------

export interface Lugar {
  punto: Punto;
  /** "Calle 10 #43A-20, El Poblado, Medellín" */
  nombre: string;
  /** Solo se encontró la calle: el punto no es de fiar. */
  aproximado?: boolean;
}

export interface LugarCercano extends Lugar {
  /** Metros entre el punto tocado y el lugar (0 si cayó dentro). */
  metros: number;
}

/** Más lejos que esto de una calle o un edificio, el punto no es una dirección real. */
const METROS_JUNTO_A_LA_VIA = 60;

/** Nombre corto de un lugar: vía y placa (o nombre del sitio), barrio y municipio. */
export function nombreLugar(r: ResultadoNominatim): string {
  const a = r.address ?? {};
  const via = [a.road, a.house_number].filter(Boolean).join(' # ');
  const sitio = r.name && r.name !== a.road ? r.name : '';
  const barrio = a.neighbourhood ?? a.suburb ?? a.village ?? '';
  const municipio = (a.town ?? a.city ?? a.municipality ?? a.county ?? '').replace(/^Perímetro Urbano /i, '');
  const partes = [...new Set([sitio, via, barrio, municipio].filter(Boolean))];
  return partes.join(', ') || (r.display_name ?? '').split(', ').slice(0, 3).join(', ');
}

/**
 * Elige dónde queda la parada al soltarla en `punto`: ahí mismo si está junto a una vía o dentro de un
 * edificio; si no, en la dirección real más cercana.
 */
export function lugarDesdeInverso(r: ResultadoNominatim, punto: Punto): LugarCercano {
  const nombre = nombreLugar(r);
  const metros = Math.round(distanciaKm(punto, puntoDe(r)) * 1000);
  const dentro = r.category !== 'highway' && dentroDeCaja(punto, cajaDeNominatim(r));
  if (dentro || metros <= METROS_JUNTO_A_LA_VIA) return { punto, nombre, metros: 0 };
  return { punto: puntoDe(r), nombre, metros };
}

/** Dirección real que hay en un punto del mapa (o la más cercana). null si no hay ninguna en Colombia. */
export async function lugarEn(punto: Punto, senal?: AbortSignal): Promise<LugarCercano | null> {
  const r = (await consultar(
    'reverse',
    { lat: String(punto.lat), lon: String(punto.lng), zoom: '18', addressdetails: '1' },
    senal,
  )) as ResultadoNominatim & { error?: string };
  if (r.error || r.place_rank < 26 || r.address?.country_code !== 'co') return null;
  return lugarDesdeInverso(r, punto);
}

/** Busca una dirección o un sitio escrito a mano (edificio, unidad, barrio…) para reemplazar una ubicación. */
export async function buscarLugares(texto: string, ciudad: string, nucleo: NucleoDireccion | null, senal?: AbortSignal): Promise<Lugar[]> {
  if (nucleo) {
    const caja = ciudad ? await buscarCajaLugar('', ciudad, senal) : null;
    const r = await ubicarDireccion(texto, ciudad, nucleo, caja, senal);
    if (!r.punto || !(r.precision === 'exacta' || r.precision === 'cruce' || r.precision === 'calle')) return [];
    const nota = r.precision === 'exacta' ? '' : r.precision === 'cruce' ? ' (esquina)' : ' (solo la calle, aproximada)';
    return [{ punto: r.punto, nombre: `${[nucleo.legible, ciudad].filter(Boolean).join(', ')}${nota}`, aproximado: r.precision === 'calle' }];
  }
  const res = await buscarNominatim({ q: [texto, ciudad, 'Colombia'].filter(Boolean).join(', '), limit: '5', addressdetails: '1' }, senal);
  return res.filter((r) => r.place_rank >= 26).map((r) => ({ punto: puntoDe(r), nombre: nombreLugar(r) }));
}
