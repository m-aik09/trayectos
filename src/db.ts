import Dexie, { type EntityTable } from 'dexie';
import type { Caja, Punto } from './lib/geo';
import { esReutilizable, type Precision } from './lib/geocodificar';
import { claveDireccion, consultaWaze } from './lib/direccion';
import { normalizarClave } from './lib/texto';

export type EstadoParada = 'pendiente' | 'entregado' | 'no_entregado' | 'reprogramado';

export interface Ruta {
  id: number;
  nombre: string;
  creadaEn: number;
  archivo: string;
  totalParadas: number;
  totalSobres: number;
  /** Punto de partida de la última optimización. */
  origen?: Punto;
  optimizadaEn?: number;
  respetarZonas?: boolean;
}

/** Ubicaciones ya encontradas, por dirección: se reutilizan en rutas futuras. */
export interface UbicacionGuardada {
  clave: string;
  lat: number;
  lng: number;
  precision: Precision;
  actualizadaEn: number;
}

/** Caja geográfica de cada barrio/municipio ya buscado. */
export interface LugarGuardado {
  clave: string;
  caja: Caja | null;
  actualizadoEn: number;
}

export interface Parada {
  id: number;
  rutaId: number;
  orden: number;
  nombre: string;
  direccion: string;
  direccionesAlternas: string[];
  telefonos: string[];
  ciudad: string;
  zona: string;
  documento: string;
  sobres: number;
  filas: number[];
  consultaWaze: string;
  estado: EstadoParada;
  /** Motivo de la novedad (no entregado / reprogramado). */
  motivo?: string;
  nota?: string;
  /** Cuántas fotos de evidencia tiene (se guarda aquí para no cargar las fotos en la lista). */
  fotos?: number;
  /** Momento del último cambio de estado. */
  actualizadoEn?: number;
  lat?: number;
  lng?: number;
  precision?: Precision;
}

export interface Evidencia {
  id: number;
  paradaId: number;
  rutaId: number;
  /** Foto comprimida con la marca de fecha, hora y cliente. */
  foto: Blob;
  miniatura: Blob;
  tomadaEn: number;
  lat?: number;
  lng?: number;
}

export const db = new Dexie('trayectos') as Dexie & {
  rutas: EntityTable<Ruta, 'id'>;
  paradas: EntityTable<Parada, 'id'>;
  evidencias: EntityTable<Evidencia, 'id'>;
  ubicaciones: EntityTable<UbicacionGuardada, 'clave'>;
  lugares: EntityTable<LugarGuardado, 'clave'>;
};

db.version(1).stores({
  rutas: '++id, creadaEn',
  paradas: '++id, rutaId, [rutaId+orden]',
});

db.version(2).stores({
  evidencias: '++id, paradaId, rutaId',
});

db.version(3).stores({
  ubicaciones: 'clave',
  lugares: 'clave',
});

/** Clave con la que se recuerda la ubicación de una dirección. */
export function claveUbicacion(p: { direccion: string; ciudad: string }) {
  return `${claveDireccion(p.direccion)}|${normalizarClave(p.ciudad)}`;
}

/**
 * Guarda la ubicación de una parada. Si es buena, también la recuerda para rutas futuras
 * y la aplica a las demás paradas pendientes de la misma ruta con la misma dirección.
 */
export async function guardarUbicacion(parada: Parada, punto: Punto, precision: Precision) {
  const clave = claveUbicacion(parada);
  await db.transaction('rw', db.paradas, db.ubicaciones, async () => {
    const mismas = await db.paradas
      .where('rutaId')
      .equals(parada.rutaId)
      .filter((p) => p.id === parada.id || claveUbicacion(p) === clave)
      .toArray();
    for (const p of mismas) {
      await db.paradas.update(p.id, { lat: punto.lat, lng: punto.lng, precision });
    }
    if (esReutilizable(precision)) {
      await db.ubicaciones.put({ clave, lat: punto.lat, lng: punto.lng, precision, actualizadaEn: Date.now() });
    }
  });
}

export interface DatosEditables {
  nombre: string;
  direccion: string;
  telefonos: string[];
  ciudad: string;
  zona: string;
  documento: string;
  sobres: number;
}

/**
 * Corrige los datos de un cliente. Si cambia la dirección o la ciudad, se borra la ubicación
 * en el mapa (habrá que volver a buscarla con "Organizar").
 */
export async function editarParada(parada: Parada, datos: DatosEditables) {
  const cambiaLugar =
    claveUbicacion({ direccion: datos.direccion, ciudad: datos.ciudad }) !== claveUbicacion(parada);
  await db.transaction('rw', db.paradas, db.rutas, async () => {
    await db.paradas.update(parada.id, {
      ...datos,
      consultaWaze: consultaWaze(datos.direccion, datos.ciudad),
      ...(cambiaLugar ? { lat: undefined, lng: undefined, precision: undefined } : {}),
    });
    const todas = await db.paradas.where('rutaId').equals(parada.rutaId).toArray();
    await db.rutas.update(parada.rutaId, { totalSobres: todas.reduce((s, p) => s + p.sobres, 0) });
  });
}

/** Guarda un nuevo orden de visita (lista completa de ids en orden). */
export async function guardarOrden(ids: number[]) {
  await db.transaction('rw', db.paradas, async () => {
    for (let i = 0; i < ids.length; i++) await db.paradas.update(ids[i], { orden: i });
  });
}

/** Mueve una parada una posición arriba (-1) o abajo (+1). */
export async function moverParada(rutaId: number, paradaId: number, delta: -1 | 1) {
  const lista = await db.paradas.where('[rutaId+orden]').between([rutaId, -Infinity], [rutaId, Infinity]).toArray();
  const i = lista.findIndex((p) => p.id === paradaId);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= lista.length) return;
  [lista[i], lista[j]] = [lista[j], lista[i]];
  await guardarOrden(lista.map((p) => p.id));
}

export async function borrarRuta(rutaId: number) {
  await db.transaction('rw', db.rutas, db.paradas, db.evidencias, async () => {
    await db.evidencias.where('rutaId').equals(rutaId).delete();
    await db.paradas.where('rutaId').equals(rutaId).delete();
    await db.rutas.delete(rutaId);
  });
}

export async function cambiarEstado(paradaId: number, estado: EstadoParada, motivo?: string) {
  const conMotivo = estado === 'no_entregado' || estado === 'reprogramado';
  await db.paradas.update(paradaId, {
    estado,
    motivo: conMotivo ? motivo : undefined,
    actualizadoEn: Date.now(),
  });
}

export async function agregarEvidencia(datos: Omit<Evidencia, 'id'>) {
  await db.transaction('rw', db.paradas, db.evidencias, async () => {
    await db.evidencias.add(datos as Evidencia);
    const fotos = await db.evidencias.where('paradaId').equals(datos.paradaId).count();
    await db.paradas.update(datos.paradaId, { fotos });
  });
}

export async function borrarEvidencia(evidencia: Evidencia) {
  await db.transaction('rw', db.paradas, db.evidencias, async () => {
    await db.evidencias.delete(evidencia.id);
    const fotos = await db.evidencias.where('paradaId').equals(evidencia.paradaId).count();
    await db.paradas.update(evidencia.paradaId, { fotos });
  });
}
