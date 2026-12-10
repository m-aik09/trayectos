import { normalizar, tituloPropio } from './texto';

/**
 * Núcleo de una dirección colombiana: "CALLE 12A # 34B - 56 SUR, APTO 101..." ->
 * tipo=cl, via=45a, cruce=39b, placa=226, sur.
 * Sirve para reconocer que dos textos distintos son la misma dirección y para
 * construir una búsqueda limpia en Waze (sin apartamento, barrio, etc.).
 */
export interface NucleoDireccion {
  tipo: string;
  via: string;
  cruce: string;
  placa: string;
  sur: boolean;
  este: boolean;
  /** Clave canónica para comparar: "cl 12a 34b 56 sur" */
  clave: string;
  /** Forma legible para buscar: "Calle 12A #34B-56 Sur" */
  legible: string;
  /** Nombre de la vía como suele aparecer en el mapa: "Calle 12A Sur" */
  nombreVia: string;
  /** Placa: "34B-56" */
  placaLegible: string;
}

const TIPOS: Record<string, { canon: string; nombre: string }> = {
  'avenida calle': { canon: 'ac', nombre: 'Avenida Calle' },
  'av calle': { canon: 'ac', nombre: 'Avenida Calle' },
  'avenida carrera': { canon: 'ak', nombre: 'Avenida Carrera' },
  'av carrera': { canon: 'ak', nombre: 'Avenida Carrera' },
  calle: { canon: 'cl', nombre: 'Calle' },
  cll: { canon: 'cl', nombre: 'Calle' },
  cl: { canon: 'cl', nombre: 'Calle' },
  carrera: { canon: 'kr', nombre: 'Carrera' },
  cra: { canon: 'kr', nombre: 'Carrera' },
  crr: { canon: 'kr', nombre: 'Carrera' },
  kra: { canon: 'kr', nombre: 'Carrera' },
  kr: { canon: 'kr', nombre: 'Carrera' },
  cr: { canon: 'kr', nombre: 'Carrera' },
  avenida: { canon: 'av', nombre: 'Avenida' },
  av: { canon: 'av', nombre: 'Avenida' },
  diagonal: { canon: 'dg', nombre: 'Diagonal' },
  diag: { canon: 'dg', nombre: 'Diagonal' },
  dg: { canon: 'dg', nombre: 'Diagonal' },
  transversal: { canon: 'tv', nombre: 'Transversal' },
  trans: { canon: 'tv', nombre: 'Transversal' },
  tv: { canon: 'tv', nombre: 'Transversal' },
  tr: { canon: 'tv', nombre: 'Transversal' },
  circular: { canon: 'cq', nombre: 'Circular' },
  cir: { canon: 'cq', nombre: 'Circular' },
  cq: { canon: 'cq', nombre: 'Circular' },
};

const ALTERNATIVA_TIPOS = Object.keys(TIPOS)
  .sort((a, b) => b.length - a.length)
  .map((t) => t.replace(' ', '\\s+'))
  .join('|');

// Letras de una vía ("12A", "27 AA"), sin confundirse con "sur", "este" o palabras sueltas.
const LETRAS = '([a-z]{1,2})(?![a-z])';

const PATRON = new RegExp(
  `(?:^|[^a-z])(${ALTERNATIVA_TIPOS})\\.?\\s*` +
    `(\\d{1,3})\\s*(?:${LETRAS})?\\s*(bis)?\\s*(?:([a-z])(?![a-z]))?\\s*(sur|este)?\\s*` + // vía
    `#?\\s*` +
    `(\\d{1,3})\\s*(?:${LETRAS})?\\s*(bis)?\\s*(sur|este)?\\s*` + // cruce
    `(?:[-–—]\\s*|\\s+)` +
    `(\\d{1,3})(?!\\d)\\s*(sur|este)?`, // placa
);

export function extraerNucleo(direccion: string): NucleoDireccion | null {
  const texto = normalizar(direccion)
    .replace(/\b(?:no|nro|num|numero)\.?\s*(?=\d)/g, '# ')
    .replace(/n[°º]\s*/g, '# ');
  const m = PATRON.exec(texto);
  if (!m) return null;

  const [, tipoTxt, n1, l1 = '', bis1 = '', l1b = '', orient1 = '', n2, l2 = '', bis2 = '', orientCruce = '', n3, orient2 = ''] =
    m;
  const tipo = TIPOS[tipoTxt.replace(/\s+/g, ' ')];
  if (!tipo) return null;

  const resto = texto.slice(m.index + m[0].length);
  const orientaciones = [orient1, orientCruce, orient2];
  const sur = orientaciones.includes('sur') || /^\s*,?\s*sur\b/.test(resto);
  const este = orientaciones.includes('este');
  // "Sur" califica a las calles (van de oriente a occidente): en "Carrera 45 # 70 Sur - 10"
  // la del sur es la Calle 70, no la Carrera 45.
  const esCalle = tipo.canon === 'cl' || tipo.canon === 'dg' || tipo.canon === 'ac';
  const viaSur = orient1 === 'sur' || (sur && esCalle && orientCruce !== 'sur');

  const via = `${Number(n1)}${l1}${bis1 ? 'bis' : ''}${l1b}`;
  const cruce = `${Number(n2)}${l2}${bis2 ? 'bis' : ''}`;
  const placa = String(Number(n3));
  const sufijo = `${sur ? ' sur' : ''}${este ? ' este' : ''}`;

  const viaLegible = `${Number(n1)}${l1.toUpperCase()}${bis1 ? ' Bis' : ''}${l1b ? ' ' + l1b.toUpperCase() : ''}`;
  const cruceLegible = `${Number(n2)}${l2.toUpperCase()}${bis2 ? ' Bis' : ''}`;

  return {
    tipo: tipo.canon,
    via,
    cruce,
    placa,
    sur,
    este,
    clave: `${tipo.canon} ${via} ${cruce} ${placa}${sufijo}`,
    legible: `${tipo.nombre} ${viaLegible} #${cruceLegible}-${n3}${sur ? ' Sur' : ''}${este ? ' Este' : ''}`,
    nombreVia: `${tipo.nombre} ${viaLegible}${viaSur ? ' Sur' : ''}${este && !esCalle ? ' Este' : ''}`,
    placaLegible: `${cruceLegible}-${n3}`,
  };
}

/** Clave para decidir si dos direcciones son la misma. */
export function claveDireccion(direccion: string): string {
  return extraerNucleo(direccion)?.clave ?? normalizar(direccion).replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Texto que se envía a Waze para buscar la dirección. */
export function consultaWaze(direccion: string, ciudad: string): string {
  const nucleo = extraerNucleo(direccion);
  const partes = [nucleo ? nucleo.legible : direccion.trim()];
  if (ciudad.trim()) partes.push(tituloPropio(ciudad.trim()));
  partes.push('Colombia');
  return partes.join(', ');
}

export function enlaceWaze(consulta: string, lat?: number, lng?: number): string {
  if (lat != null && lng != null) return `https://waze.com/ul?ll=${lat},${lng}&navigate=yes`;
  return `https://waze.com/ul?q=${encodeURIComponent(consulta)}&navigate=yes`;
}
