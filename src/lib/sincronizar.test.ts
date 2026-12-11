import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { borrarRuta, cambiarEstado, db, guardarUbicacion, type Parada, type Ruta } from '../db';
import { cambiosPendientes, sincronizar, type Cursores, type FilaNube, type Remoto, type TablaNube } from './sincronizar';

/** Nube simulada con las mismas reglas que el SQL: gana el último cambio y marca la hora del servidor. */
class NubeFalsa implements Remoto {
  tablas: Record<TablaNube, Map<string, FilaNube>> = { rutas: new Map(), paradas: new Map(), ubicaciones: new Map() };
  reloj = Date.UTC(2026, 11, 10, 12);
  llamadas = 0;

  private hora() {
    this.reloj += 1000;
    return new Date(this.reloj).toISOString();
  }
  private clave(tabla: TablaNube, f: FilaNube) {
    return tabla === 'ubicaciones' ? f.clave! : f.uid!;
  }
  /** Escritura como la haría otro dispositivo (o la app). */
  escribir(tabla: TablaNube, f: FilaNube) {
    const k = this.clave(tabla, f);
    const actual = this.tablas[tabla].get(k);
    if (actual && Date.parse(f.modificado_en) < Date.parse(actual.modificado_en)) return;
    this.tablas[tabla].set(k, { ...actual, ...f, actualizado_en: this.hora() });
  }
  async subir(tabla: TablaNube, filas: FilaNube[]) {
    this.llamadas++;
    for (const f of filas) this.escribir(tabla, f);
  }
  async borrarRutas(uids: string[], momento: string) {
    this.llamadas++;
    for (const uid of uids) {
      const r = this.tablas.rutas.get(uid);
      if (r) this.escribir('rutas', { ...r, borrado_en: momento, modificado_en: momento });
      for (const p of this.tablas.paradas.values()) {
        if (p.ruta_uid === uid) this.escribir('paradas', { ...p, borrado_en: momento, modificado_en: momento });
      }
    }
  }
  async bajar(tabla: TablaNube, desde: string | null, desplazamiento: number, limite: number) {
    return [...this.tablas[tabla].values()]
      .filter((f) => !desde || Date.parse(f.actualizado_en!) > Date.parse(desde))
      .sort((a, b) => Date.parse(a.actualizado_en!) - Date.parse(b.actualizado_en!))
      .slice(desplazamiento, desplazamiento + limite);
  }
}

function cursoresEnMemoria(): Cursores {
  const m = new Map<TablaNube, string>();
  return { leer: (t) => m.get(t) ?? null, guardar: (t, v) => void m.set(t, v) };
}

// Datos inventados.
async function crearRutaLocal(nombre: string, paradas = 2) {
  const rutaId = await db.rutas.add({
    nombre,
    creadaEn: Date.now(),
    archivo: 'ejemplo.xlsx',
    totalParadas: paradas,
    totalSobres: paradas,
  } as Ruta);
  await db.paradas.bulkAdd(
    Array.from({ length: paradas }, (_, i) => ({
      rutaId,
      orden: i,
      nombre: `CLIENTE ${i + 1}`,
      direccion: `Calle ${i + 1} # 2-3`,
      direccionesAlternas: [],
      telefonos: [],
      ciudad: 'ENVIGADO',
      zona: '',
      documento: '',
      sobres: 1,
      filas: [i + 2],
      consultaWaze: '',
      estado: 'pendiente',
      fotos: i === 0 ? 2 : 0,
    })) as unknown as Parada[],
  );
  return rutaId;
}

let nube: NubeFalsa;
let cursores: Cursores;

beforeEach(async () => {
  await Promise.all([db.rutas.clear(), db.paradas.clear(), db.ubicaciones.clear(), db.borrados.clear()]);
  nube = new NubeFalsa();
  cursores = cursoresEnMemoria();
});

describe('sincronización', () => {
  it('lo creado en el dispositivo queda con uid y pendiente de subir', async () => {
    const rutaId = await crearRutaLocal('Ruta A');
    const ruta = (await db.rutas.get(rutaId))!;
    expect(ruta.uid).toMatch(/^[0-9a-f-]{36}$/);
    expect(ruta.sucio).toBe(1);
    expect(await cambiosPendientes()).toBe(3);
  });

  it('sube rutas y paradas sin los campos locales y las deja limpias', async () => {
    const rutaId = await crearRutaLocal('Ruta A');
    const r = await sincronizar(nube, cursores);
    expect(r.subidas).toBe(3);

    const ruta = (await db.rutas.get(rutaId))!;
    const enNube = nube.tablas.rutas.get(ruta.uid!)!;
    expect(enNube.datos).toMatchObject({ nombre: 'Ruta A', totalParadas: 2 });
    expect(enNube.datos).not.toHaveProperty('id');
    expect(enNube.datos).not.toHaveProperty('sucio');

    const parada = [...nube.tablas.paradas.values()][0];
    expect(parada.ruta_uid).toBe(ruta.uid);
    expect(parada.datos).not.toHaveProperty('fotos');
    expect(parada.datos).not.toHaveProperty('rutaId');
    expect(await cambiosPendientes()).toBe(0);

    // Sincronizar otra vez no vuelve a subir nada (lo que baja no se marca como cambio).
    const llamadas = nube.llamadas;
    const otra = await sincronizar(nube, cursores);
    expect(otra.subidas).toBe(0);
    expect(nube.llamadas).toBe(llamadas);
    expect(await cambiosPendientes()).toBe(0);
  });

  it('los cambios de otro dispositivo llegan y se conservan las fotos locales', async () => {
    const rutaId = await crearRutaLocal('Ruta A');
    await sincronizar(nube, cursores);
    const [p1] = await db.paradas.where('rutaId').equals(rutaId).sortBy('orden');

    const remota = nube.tablas.paradas.get(p1.uid!)!;
    nube.escribir('paradas', {
      ...remota,
      datos: { ...remota.datos, estado: 'entregado', nota: 'Recibió la portería' },
      modificado_en: new Date(Date.now() + 60_000).toISOString(),
    });
    const r = await sincronizar(nube, cursores);
    expect(r.bajadas).toBeGreaterThan(0);

    const local = (await db.paradas.get(p1.id))!;
    expect(local.estado).toBe('entregado');
    expect(local.nota).toBe('Recibió la portería');
    expect(local.fotos).toBe(2);
    expect(local.sucio).toBe(0);
    expect(await cambiosPendientes()).toBe(0);
  });

  it('un cambio local sube; si la nube tiene uno más nuevo, gana la nube', async () => {
    const rutaId = await crearRutaLocal('Ruta A');
    await sincronizar(nube, cursores);
    const [p1, p2] = await db.paradas.where('rutaId').equals(rutaId).sortBy('orden');

    await cambiarEstado(p1.id, 'no_entregado', 'Cliente ausente');
    expect(await cambiosPendientes()).toBe(1);

    // Mientras tanto, otro dispositivo cambió p2 más tarde que este cambio local de p2.
    await cambiarEstado(p2.id, 'reprogramado', 'Otro');
    const remota = nube.tablas.paradas.get(p2.uid!)!;
    nube.escribir('paradas', {
      ...remota,
      datos: { ...remota.datos, estado: 'entregado' },
      modificado_en: new Date(Date.now() + 60_000).toISOString(),
    });

    await sincronizar(nube, cursores);
    expect(nube.tablas.paradas.get(p1.uid!)!.datos).toMatchObject({ estado: 'no_entregado', motivo: 'Cliente ausente' });
    expect((await db.paradas.get(p2.id))!.estado).toBe('entregado');
    expect(nube.tablas.paradas.get(p2.uid!)!.datos.estado).toBe('entregado');
  });

  it('una ruta creada en otro dispositivo aparece con sus paradas', async () => {
    const uid = crypto.randomUUID();
    const ahora = new Date().toISOString();
    nube.escribir('rutas', {
      uid,
      datos: { nombre: 'Ruta del PC', creadaEn: 1, archivo: 'pc.xlsx', totalParadas: 1, totalSobres: 2 },
      modificado_en: ahora,
    });
    nube.escribir('paradas', {
      uid: crypto.randomUUID(),
      ruta_uid: uid,
      datos: { orden: 0, nombre: 'CLIENTE PC', direccion: 'Calle 9 # 9-9', direccionesAlternas: [], telefonos: [], ciudad: 'ITAGUI', zona: '', documento: '', sobres: 2, filas: [2], consultaWaze: '', estado: 'pendiente' },
      modificado_en: ahora,
    });

    await sincronizar(nube, cursores);
    const ruta = (await db.rutas.where('uid').equals(uid).first())!;
    expect(ruta.nombre).toBe('Ruta del PC');
    const paradas = await db.paradas.where('rutaId').equals(ruta.id).toArray();
    expect(paradas).toHaveLength(1);
    expect(paradas[0]).toMatchObject({ nombre: 'CLIENTE PC', fotos: 0, sucio: 0 });
    expect(await cambiosPendientes()).toBe(0);
  });

  it('borrar una ruta aquí la borra en la nube, y al revés', async () => {
    const a = await crearRutaLocal('Ruta A');
    const b = await crearRutaLocal('Ruta B');
    await sincronizar(nube, cursores);
    const uidA = (await db.rutas.get(a))!.uid!;
    const uidB = (await db.rutas.get(b))!.uid!;

    await borrarRuta(a);
    expect(await cambiosPendientes()).toBe(1);
    const r = await sincronizar(nube, cursores);
    expect(r.borradas).toBe(1);
    expect(nube.tablas.rutas.get(uidA)!.borrado_en).toBeTruthy();
    expect([...nube.tablas.paradas.values()].filter((p) => p.ruta_uid === uidA).every((p) => p.borrado_en)).toBe(true);
    expect(await db.rutas.get(a)).toBeUndefined();

    // Otro dispositivo borró la ruta B.
    await nube.borrarRutas([uidB], new Date(Date.now() + 1000).toISOString());
    await sincronizar(nube, cursores);
    expect(await db.rutas.get(b)).toBeUndefined();
    expect(await db.paradas.where('rutaId').equals(b).count()).toBe(0);
    expect(await cambiosPendientes()).toBe(0);
  });

  it('las ubicaciones aprendidas se comparten', async () => {
    const rutaId = await crearRutaLocal('Ruta A', 1);
    const [p] = await db.paradas.where('rutaId').equals(rutaId).toArray();
    await guardarUbicacion(p, { lat: 6.17, lng: -75.59 }, 'manual');
    await sincronizar(nube, cursores);
    expect(nube.tablas.ubicaciones.size).toBe(1);
    expect([...nube.tablas.ubicaciones.values()][0].datos).toMatchObject({ lat: 6.17, precision: 'manual' });

    nube.escribir('ubicaciones', {
      clave: 'cl 50 50 50|itagui',
      datos: { lat: 6.18, lng: -75.6, precision: 'gps', actualizadaEn: 1 },
      modificado_en: new Date().toISOString(),
    });
    await sincronizar(nube, cursores);
    expect(await db.ubicaciones.get('cl 50 50 50|itagui')).toMatchObject({ precision: 'gps', sucio: 0 });
  });

  it('baja por lotes cuando hay muchas filas', async () => {
    const uid = crypto.randomUUID();
    const ahora = new Date().toISOString();
    nube.escribir('rutas', { uid, datos: { nombre: 'Grande', creadaEn: 2, archivo: '', totalParadas: 1200, totalSobres: 1200 }, modificado_en: ahora });
    for (let i = 0; i < 1200; i++) {
      nube.escribir('paradas', {
        uid: crypto.randomUUID(),
        ruta_uid: uid,
        datos: { orden: i, nombre: `C${i}`, direccion: '', direccionesAlternas: [], telefonos: [], ciudad: '', zona: '', documento: '', sobres: 1, filas: [], consultaWaze: '', estado: 'pendiente' },
        modificado_en: ahora,
      });
    }
    await sincronizar(nube, cursores);
    const ruta = (await db.rutas.where('uid').equals(uid).first())!;
    expect(await db.paradas.where('rutaId').equals(ruta.id).count()).toBe(1200);
  });
});
