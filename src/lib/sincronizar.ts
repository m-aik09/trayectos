/**
 * Sincronización de los datos del dispositivo con la nube.
 *
 * - Primero en el dispositivo: la app siempre lee y escribe en IndexedDB; cada cambio deja la
 *   fila marcada (`sucio`) y aquí se sube cuando hay internet.
 * - Gana el último cambio (`modificadoEn`), tanto en la nube (disparador en Postgres) como aquí.
 * - Para bajar, cada dispositivo recuerda hasta qué hora del servidor ya leyó (cursor).
 * - Las fotos no se sincronizan.
 */
import Dexie, { type Table, type Transaction } from 'dexie';
import { borrarRuta, db, type Parada, type Ruta, type UbicacionGuardada } from '../db';

export type TablaNube = 'rutas' | 'paradas' | 'ubicaciones';

export interface FilaNube {
  uid?: string;
  ruta_uid?: string;
  clave?: string;
  datos: Record<string, unknown>;
  modificado_en: string;
  actualizado_en?: string;
  borrado_en?: string | null;
}

/** Lo que la sincronización necesita de la nube (Supabase en la app, una simulación en las pruebas). */
export interface Remoto {
  subir(tabla: TablaNube, filas: FilaNube[]): Promise<void>;
  /** Marca como borradas las rutas y todas sus paradas. */
  borrarRutas(uids: string[], momento: string): Promise<void>;
  /** Filas cambiadas después de `desde` (hora del servidor), en orden, de a `limite`. */
  bajar(tabla: TablaNube, desde: string | null, desplazamiento: number, limite: number): Promise<FilaNube[]>;
}

export interface Cursores {
  leer(tabla: TablaNube): string | null;
  guardar(tabla: TablaNube, valor: string): void;
}

export interface ResultadoSincronizacion {
  subidas: number;
  bajadas: number;
  borradas: number;
}

const LOTE = 500;
/** Al bajar se repasan los últimos minutos, por si una escritura terminó tarde en el servidor. */
const SOLAPE_MS = 5 * 60 * 1000;

const iso = (ms: number) => new Date(ms).toISOString();
const ms = (texto: string) => Date.parse(texto);

// ---------- Conversión entre el dispositivo y la nube ----------

export function rutaANube(r: Ruta): FilaNube {
  const { id: _id, uid, sucio: _s, modificadoEn, ...datos } = r;
  return { uid, datos, modificado_en: iso(modificadoEn ?? Date.now()) };
}

export function paradaANube(p: Parada, rutaUid: string): FilaNube {
  const { id: _id, rutaId: _r, uid, sucio: _s, modificadoEn, fotos: _f, ...datos } = p;
  return { uid, ruta_uid: rutaUid, datos, modificado_en: iso(modificadoEn ?? Date.now()) };
}

export function ubicacionANube(u: UbicacionGuardada): FilaNube {
  const { clave, sucio: _s, modificadoEn, ...datos } = u;
  return { clave, datos, modificado_en: iso(modificadoEn ?? Date.now()) };
}

/**
 * ¿Hay que aplicar aquí una fila que llegó de la nube?
 * Sí, salvo que la copia del dispositivo sea igual o más nueva.
 */
export function debeAplicar(local: { modificadoEn?: number } | undefined, modificadoNube: number): boolean {
  if (!local) return true;
  return modificadoNube > (local.modificadoEn ?? 0);
}

/** Las escrituras que vienen de la nube no se marcan como cambios por subir (ver ganchos en db.ts). */
function marcarDesdeNube() {
  const tx = Dexie.currentTransaction as (Transaction & { desdeNube?: boolean }) | null;
  if (tx) tx.desdeNube = true;
}

// ---------- Subir ----------

/** Quita la marca `sucio` solo si la fila no volvió a cambiar mientras se subía. */
async function limpiar<T extends { modificadoEn?: number }>(
  tabla: Table<T, number | string>,
  filas: { clave: number | string; modificadoEn?: number }[],
) {
  await db.transaction('rw', tabla, async () => {
    marcarDesdeNube();
    for (const f of filas) {
      const actual = await tabla.get(f.clave);
      if (actual && actual.modificadoEn === f.modificadoEn) await tabla.update(f.clave, { sucio: 0 } as never);
    }
  });
}

async function subirEnLotes(remoto: Remoto, tabla: TablaNube, filas: FilaNube[]) {
  for (let i = 0; i < filas.length; i += LOTE) await remoto.subir(tabla, filas.slice(i, i + LOTE));
}

async function subir(remoto: Remoto): Promise<{ subidas: number; borradas: number }> {
  const borrados = await db.borrados.toArray();
  if (borrados.length) {
    // Una sola llamada con la hora del borrado más reciente.
    await remoto.borrarRutas(
      borrados.map((b) => b.uid),
      iso(Math.max(...borrados.map((b) => b.momento))),
    );
    await db.borrados.bulkDelete(borrados.map((b) => b.uid));
  }

  const rutas = await db.rutas.where('sucio').equals(1).toArray();
  await subirEnLotes(remoto, 'rutas', rutas.map(rutaANube));
  await limpiar(db.rutas as never, rutas.map((r) => ({ clave: r.id, modificadoEn: r.modificadoEn })));

  const paradas = await db.paradas.where('sucio').equals(1).toArray();
  const uidRuta = new Map((await db.rutas.toArray()).map((r) => [r.id, r.uid!]));
  const paradasConRuta = paradas.filter((p) => uidRuta.has(p.rutaId));
  await subirEnLotes(remoto, 'paradas', paradasConRuta.map((p) => paradaANube(p, uidRuta.get(p.rutaId)!)));
  await limpiar(db.paradas as never, paradasConRuta.map((p) => ({ clave: p.id, modificadoEn: p.modificadoEn })));

  const ubicaciones = await db.ubicaciones.where('sucio').equals(1).toArray();
  await subirEnLotes(remoto, 'ubicaciones', ubicaciones.map(ubicacionANube));
  await limpiar(db.ubicaciones as never, ubicaciones.map((u) => ({ clave: u.clave, modificadoEn: u.modificadoEn })));

  return { subidas: rutas.length + paradasConRuta.length + ubicaciones.length, borradas: borrados.length };
}

// ---------- Bajar ----------

async function aplicarRutas(filas: FilaNube[]) {
  await db.transaction('rw', [db.rutas, db.paradas, db.evidencias, db.borrados], async () => {
    marcarDesdeNube();
    for (const f of filas) {
      if (!f.uid) continue;
      const local = await db.rutas.where('uid').equals(f.uid).first();
      if (f.borrado_en) {
        if (local) await borrarRuta(local.id, false);
        continue;
      }
      if (await db.borrados.get(f.uid)) continue; // borrada aquí; el aviso a la nube va en camino
      const modificadoEn = ms(f.modificado_en);
      if (!debeAplicar(local, modificadoEn)) continue;
      const fila = { ...(f.datos as Omit<Ruta, 'id'>), uid: f.uid, modificadoEn, sucio: 0 as const };
      if (local) await db.rutas.put({ ...fila, id: local.id });
      else await db.rutas.add(fila as Ruta);
    }
  });
}

async function aplicarParadas(filas: FilaNube[]) {
  await db.transaction('rw', [db.rutas, db.paradas], async () => {
    marcarDesdeNube();
    const idRuta = new Map<string, number>();
    for (const f of filas) {
      if (!f.uid || !f.ruta_uid) continue;
      const local = await db.paradas.where('uid').equals(f.uid).first();
      if (f.borrado_en) {
        if (local) await db.paradas.delete(local.id);
        continue;
      }
      if (!idRuta.has(f.ruta_uid)) {
        const ruta = await db.rutas.where('uid').equals(f.ruta_uid).first();
        if (ruta) idRuta.set(f.ruta_uid, ruta.id);
      }
      const rutaId = idRuta.get(f.ruta_uid);
      if (rutaId == null) continue; // la ruta no está en este dispositivo (p. ej. se borró aquí)
      const modificadoEn = ms(f.modificado_en);
      if (!debeAplicar(local, modificadoEn)) continue;
      const fila = {
        ...(f.datos as Omit<Parada, 'id'>),
        uid: f.uid,
        rutaId,
        fotos: local?.fotos ?? 0,
        modificadoEn,
        sucio: 0 as const,
      };
      if (local) await db.paradas.put({ ...fila, id: local.id });
      else await db.paradas.add(fila as Parada);
    }
  });
}

async function aplicarUbicaciones(filas: FilaNube[]) {
  await db.transaction('rw', db.ubicaciones, async () => {
    marcarDesdeNube();
    for (const f of filas) {
      if (!f.clave) continue;
      const local = await db.ubicaciones.get(f.clave);
      const modificadoEn = ms(f.modificado_en);
      if (!debeAplicar(local, modificadoEn)) continue;
      await db.ubicaciones.put({ ...(f.datos as Omit<UbicacionGuardada, 'clave'>), clave: f.clave, modificadoEn, sucio: 0 });
    }
  });
}

const APLICAR: Record<TablaNube, (filas: FilaNube[]) => Promise<void>> = {
  rutas: aplicarRutas,
  paradas: aplicarParadas,
  ubicaciones: aplicarUbicaciones,
};

async function bajar(remoto: Remoto, cursores: Cursores): Promise<number> {
  let total = 0;
  // Primero las rutas, para que las paradas encuentren su ruta.
  for (const tabla of ['rutas', 'paradas', 'ubicaciones'] as TablaNube[]) {
    const cursor = cursores.leer(tabla);
    const desde = cursor ? iso(ms(cursor) - SOLAPE_MS) : null;
    let maximo = cursor;
    for (let desplazamiento = 0; ; desplazamiento += LOTE) {
      const filas = await remoto.bajar(tabla, desde, desplazamiento, LOTE);
      await APLICAR[tabla](filas);
      total += filas.length;
      for (const f of filas) if (f.actualizado_en && (!maximo || ms(f.actualizado_en) > ms(maximo))) maximo = f.actualizado_en;
      if (maximo) cursores.guardar(tabla, maximo);
      if (filas.length < LOTE) break;
    }
  }
  return total;
}

/** Sube los cambios de este dispositivo y baja los de los demás. */
export async function sincronizar(remoto: Remoto, cursores: Cursores): Promise<ResultadoSincronizacion> {
  const { subidas, borradas } = await subir(remoto);
  const bajadas = await bajar(remoto, cursores);
  return { subidas, bajadas, borradas };
}

/** Cuántos cambios de este dispositivo faltan por subir. */
export async function cambiosPendientes(): Promise<number> {
  const [r, p, u, b] = await Promise.all([
    db.rutas.where('sucio').equals(1).count(),
    db.paradas.where('sucio').equals(1).count(),
    db.ubicaciones.where('sucio').equals(1).count(),
    db.borrados.count(),
  ]);
  return r + p + u + b;
}
