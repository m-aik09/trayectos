import { claveDireccion, consultaWaze } from './direccion';
import { repararTelefonoYDocumento, separarTelefonos } from './telefono';
import { normalizarClave } from './texto';
import type { Mapeo } from './columnas';

/** Una fila del archivo ya leída según el mapeo de columnas. */
export interface FilaCliente {
  /** Número de fila en el archivo original (1 = primera fila), para poder rastrearla. */
  fila: number;
  nombre: string;
  direccion: string;
  telefono: string;
  ciudad: string;
  zona: string;
  documento: string;
}

/** Una parada de la ruta: un cliente en una dirección, con uno o más sobres. */
export interface ParadaAgrupada {
  clave: string;
  nombre: string;
  /** Dirección tal cual aparece en el archivo (la primera vez). */
  direccion: string;
  /** Otras formas en que viene escrita la misma dirección en el archivo. */
  direccionesAlternas: string[];
  telefonos: string[];
  ciudad: string;
  zona: string;
  documento: string;
  sobres: number;
  filas: number[];
  consultaWaze: string;
}

function celda(fila: unknown[], i: number): string {
  if (i < 0) return '';
  const v = fila[i];
  if (v == null) return '';
  return String(v).replace(/\s+/g, ' ').trim();
}

export function leerFilas(datos: unknown[][], mapeo: Mapeo, primeraFila: number, numerosFila: number[]): FilaCliente[] {
  const resultado: FilaCliente[] = [];
  for (let i = primeraFila; i < datos.length; i++) {
    const f = datos[i];
    const nombre = celda(f, mapeo.nombre);
    const direccion = celda(f, mapeo.direccion);
    if (!nombre && !direccion) continue;
    const { telefono, documento } = repararTelefonoYDocumento(celda(f, mapeo.telefono), celda(f, mapeo.documento));
    resultado.push({
      fila: numerosFila[i],
      nombre,
      direccion,
      telefono,
      ciudad: celda(f, mapeo.ciudad),
      zona: celda(f, mapeo.zona),
      documento,
    });
  }
  return resultado;
}

/**
 * Agrupa las filas repetidas (mismo nombre + misma dirección + misma ciudad):
 * cada repetición es un sobre más para esa parada. La dirección se compara por su
 * núcleo (Calle 12A # 34B-56 Sur), así que "APTO 101 | ZONA 2" y "APTO 101 ➖ BARRIO LAS FLORES"
 * cuentan como la misma dirección.
 */
export function agruparParadas(filas: FilaCliente[]): ParadaAgrupada[] {
  const porClave = new Map<string, ParadaAgrupada>();
  for (const f of filas) {
    const clave = [normalizarClave(f.nombre), claveDireccion(f.direccion), normalizarClave(f.ciudad)].join('|');
    const existente = porClave.get(clave);
    if (existente) {
      existente.sobres += 1;
      existente.filas.push(f.fila);
      for (const t of separarTelefonos(f.telefono)) {
        if (!existente.telefonos.includes(t)) existente.telefonos.push(t);
      }
      if (f.direccion && f.direccion !== existente.direccion && !existente.direccionesAlternas.includes(f.direccion)) {
        existente.direccionesAlternas.push(f.direccion);
      }
      if (!existente.documento && f.documento) existente.documento = f.documento;
      continue;
    }
    porClave.set(clave, {
      clave,
      nombre: f.nombre,
      direccion: f.direccion,
      direccionesAlternas: [],
      telefonos: separarTelefonos(f.telefono),
      ciudad: f.ciudad,
      zona: f.zona || f.ciudad,
      documento: f.documento,
      sobres: 1,
      filas: [f.fila],
      consultaWaze: consultaWaze(f.direccion, f.ciudad),
    });
  }
  return ordenarPorZona([...porClave.values()]);
}

/** Mantiene el orden del archivo, pero junta las paradas de una misma zona. */
export function ordenarPorZona<T extends { zona: string }>(paradas: T[]): T[] {
  const ordenZona = new Map<string, number>();
  for (const p of paradas) {
    const z = normalizarClave(p.zona);
    if (!ordenZona.has(z)) ordenZona.set(z, ordenZona.size);
  }
  return paradas
    .map((p, i) => ({ p, i }))
    .sort((a, b) => ordenZona.get(normalizarClave(a.p.zona))! - ordenZona.get(normalizarClave(b.p.zona))! || a.i - b.i)
    .map(({ p }) => p);
}
