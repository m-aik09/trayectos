import Dexie, { type EntityTable, type Table } from 'dexie';
import type { Caja, Punto } from './lib/geo';
import { esReutilizable, type Precision } from './lib/geocodificar';
import { claveDireccion, consultaWaze } from './lib/direccion';
import { normalizarClave } from './lib/texto';

export type EstadoParada = 'pendiente' | 'entregado' | 'no_entregado' | 'reprogramado';

/**
 * Campos para sincronizar con la nube. Los pone solos la base (ver los ganchos al final):
 * `uid` identifica la fila en todos los dispositivos, `modificadoEn` es el momento del último
 * cambio local y `sucio` (1/0) indica que hay un cambio sin subir.
 */
export interface Sincronizable {
  uid?: string;
  modificadoEn?: number;
  sucio?: 0 | 1;
}

/** Ruta borrada en este dispositivo, pendiente de avisar a la nube. */
export interface Borrado {
  uid: string;
  tabla: 'rutas';
  momento: number;
}

export interface Ruta extends Sincronizable {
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
export interface UbicacionGuardada extends Sincronizable {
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

export interface Parada extends Sincronizable {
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
  borrados: EntityTable<Borrado, 'uid'>;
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

// v4: sincronización. Las filas que ya existían reciben su uid y quedan pendientes de subir.
db.version(4)
  .stores({
    rutas: '++id, creadaEn, &uid, sucio',
    paradas: '++id, rutaId, [rutaId+orden], &uid, sucio',
    ubicaciones: 'clave, sucio',
    borrados: 'uid',
  })
  .upgrade(async (tx) => {
    const ahora = Date.now();
    const marcar = (fila: Sincronizable, conUid: boolean) => {
      if (conUid && !fila.uid) fila.uid = crypto.randomUUID();
      fila.modificadoEn ??= ahora;
      fila.sucio = 1;
    };
    await tx.table('rutas').toCollection().modify((r: Ruta) => marcar(r, true));
    await tx.table('paradas').toCollection().modify((p: Parada) => marcar(p, true));
    await tx.table('ubicaciones').toCollection().modify((u: UbicacionGuardada) => marcar(u, false));
  });

/** Campos que solo existen en este dispositivo: cambiarlos no hace falta subirlo. */
const SOLO_LOCALES = new Set(['fotos', 'sucio', 'modificadoEn']);

/** La sincronización marca sus transacciones así, para que sus escrituras no cuenten como cambios locales. */
const desdeNube = (tx: unknown) => !!(tx as { desdeNube?: boolean } | undefined)?.desdeNube;

/**
 * Ganchos de la base: todo cambio hecho por la app marca la fila como pendiente de subir.
 * Quien pase `sucio` explícito al crear (restaurar un respaldo) decide la marca y la fecha.
 */
function seguirCambios(tabla: Table, conUid: boolean) {
  tabla.hook('creating', (_clave, fila: Sincronizable, tx) => {
    if (conUid && !fila.uid) fila.uid = crypto.randomUUID();
    if (fila.sucio === undefined && !desdeNube(tx)) {
      fila.sucio = 1;
      fila.modificadoEn = Date.now();
    }
  });
  tabla.hook('updating', (cambios: object, _clave, _fila, tx) => {
    if (desdeNube(tx) || 'sucio' in cambios) return undefined;
    if (Object.keys(cambios).every((k) => SOLO_LOCALES.has(k))) return undefined;
    return { sucio: 1, modificadoEn: Date.now() };
  });
}
seguirCambios(db.rutas, true);
seguirCambios(db.paradas, true);
seguirCambios(db.ubicaciones, false);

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

/**
 * Borra una ruta con sus paradas y fotos. Con `avisarNube` (lo normal) queda anotada para que
 * la sincronización la borre también en la nube y en los demás dispositivos.
 */
export async function borrarRuta(rutaId: number, avisarNube = true) {
  await db.transaction('rw', [db.rutas, db.paradas, db.evidencias, db.borrados], async () => {
    const ruta = await db.rutas.get(rutaId);
    if (avisarNube && ruta?.uid) await db.borrados.put({ uid: ruta.uid, tabla: 'rutas', momento: Date.now() });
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
