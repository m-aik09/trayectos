import { normalizarClave } from './texto';

export type Campo = 'nombre' | 'direccion' | 'telefono' | 'ciudad' | 'zona' | 'documento';

export const CAMPOS: { campo: Campo; etiqueta: string; obligatorio: boolean }[] = [
  { campo: 'nombre', etiqueta: 'Nombre del cliente', obligatorio: true },
  { campo: 'direccion', etiqueta: 'Dirección', obligatorio: true },
  { campo: 'telefono', etiqueta: 'Teléfono', obligatorio: false },
  { campo: 'ciudad', etiqueta: 'Ciudad / municipio', obligatorio: false },
  { campo: 'zona', etiqueta: 'Zona / barrio / sector', obligatorio: false },
  { campo: 'documento', etiqueta: 'Cédula / documento', obligatorio: false },
];

/** Columna elegida para cada campo (índice dentro de la fila), o -1 si no se usa. */
export type Mapeo = Record<Campo, number>;

// El orden importa: "C.I. destinatario" es documento antes que nombre,
// "Teléfono dest." es teléfono antes que nombre.
const SINONIMOS: [Campo, string[]][] = [
  ['documento', ['ci', 'cc', 'cedula', 'documento', 'doc', 'identificacion', 'nit', 'id']],
  ['telefono', ['telefono', 'tel', 'celular', 'cel', 'movil', 'whatsapp']],
  ['direccion', ['direccion', 'dir', 'domicilio', 'direccion de entrega']],
  ['ciudad', ['ciudad', 'municipio', 'poblacion', 'localidad ciudad']],
  ['zona', ['zona', 'barrio', 'sector', 'localidad', 'comuna', 'corregimiento', 'ruta']],
  ['nombre', ['destinatario', 'nombre', 'nombres', 'cliente', 'razon social', 'nombre completo']],
];

export function campoDeEncabezado(encabezado: unknown): Campo | null {
  // Se quitan los puntos para que "C.I." quede como "ci".
  const palabras = ` ${normalizarClave(String(encabezado ?? '').replace(/\./g, ''))} `;
  if (!palabras.trim()) return null;
  for (const [campo, lista] of SINONIMOS) {
    if (lista.some((s) => palabras.includes(` ${s} `))) return campo;
  }
  return null;
}

export function mapeoVacio(): Mapeo {
  return { nombre: -1, direccion: -1, telefono: -1, ciudad: -1, zona: -1, documento: -1 };
}

/** Propone qué columna corresponde a cada campo a partir de los encabezados. */
export function proponerMapeo(encabezados: unknown[]): Mapeo {
  const mapeo = mapeoVacio();
  encabezados.forEach((enc, i) => {
    const campo = campoDeEncabezado(enc);
    if (campo && mapeo[campo] === -1) mapeo[campo] = i;
  });
  return mapeo;
}

/**
 * Busca la fila de encabezados entre las primeras filas: la que reconoce más campos (mínimo 2).
 * Devuelve -1 si el archivo no tiene encabezados reconocibles.
 */
export function detectarFilaEncabezados(filas: unknown[][], maxFilas = 20): number {
  let mejor = -1;
  let mejorPuntaje = 1;
  for (let i = 0; i < Math.min(filas.length, maxFilas); i++) {
    const campos = new Set(filas[i].map(campoDeEncabezado).filter(Boolean));
    if (campos.size > mejorPuntaje) {
      mejor = i;
      mejorPuntaje = campos.size;
    }
  }
  return mejor;
}
