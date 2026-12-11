import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { describe, expect, it } from 'vitest';

describe('migración a la versión con sincronización', () => {
  it('las rutas que ya estaban en el dispositivo reciben uid y quedan por subir', async () => {
    // Base como la tenía la app antes (versión 3), con datos inventados.
    const vieja = new Dexie('trayectos');
    vieja.version(1).stores({ rutas: '++id, creadaEn', paradas: '++id, rutaId, [rutaId+orden]' });
    vieja.version(2).stores({ evidencias: '++id, paradaId, rutaId' });
    vieja.version(3).stores({ ubicaciones: 'clave', lugares: 'clave' });
    const rutaId = <number>await vieja.table('rutas').add({ nombre: 'Ruta vieja', creadaEn: 1, archivo: '', totalParadas: 1, totalSobres: 1 });
    await vieja.table('paradas').add({ rutaId, orden: 0, nombre: 'CLIENTE', estado: 'entregado', fotos: 1 });
    await vieja.table('ubicaciones').put({ clave: 'cl 1 2 3|envigado', lat: 6.1, lng: -75.5, precision: 'gps', actualizadaEn: 1 });
    vieja.close();

    const { db } = await import('../db');
    const ruta = (await db.rutas.get(rutaId))!;
    expect(ruta.uid).toMatch(/^[0-9a-f-]{36}$/);
    expect(ruta.sucio).toBe(1);
    const [parada] = await db.paradas.toArray();
    expect(parada.uid).toMatch(/^[0-9a-f-]{36}$/);
    expect(parada.uid).not.toBe(ruta.uid);
    expect(parada).toMatchObject({ estado: 'entregado', fotos: 1, sucio: 1 });
    expect(await db.ubicaciones.get('cl 1 2 3|envigado')).toMatchObject({ sucio: 1 });
    expect(await db.rutas.where('sucio').equals(1).count()).toBe(1);
  });
});
