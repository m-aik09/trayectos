import { describe, expect, it } from 'vitest';
import type { Evidencia, Parada, Ruta } from '../db';
import {
  armarRespaldo,
  base64ABlob,
  blobABase64,
  leerRespaldo,
  planRestauracion,
  respaldoVencido,
  type DatosLocales,
} from './respaldo';

// Datos inventados.
const ruta = (id: number, nombre: string, creadaEn: number): Ruta => ({
  id,
  nombre,
  creadaEn,
  archivo: 'ejemplo.xlsx',
  totalParadas: 1,
  totalSobres: 1,
});
const parada = (id: number, rutaId: number, fotos = 0): Parada => ({
  id,
  rutaId,
  orden: id,
  nombre: `CLIENTE ${id}`,
  direccion: 'Calle 1 # 2-3',
  direccionesAlternas: [],
  telefonos: [],
  ciudad: 'ENVIGADO',
  zona: '',
  documento: '',
  sobres: 1,
  filas: [id],
  consultaWaze: '',
  estado: 'entregado',
  fotos,
});
// Bytes que no son texto, para probar que la ida y vuelta no los daña.
const bytes = Uint8Array.from({ length: 70_000 }, (_, i) => (i * 37) % 256);
const evidencia = (id: number, paradaId: number, rutaId: number): Evidencia => ({
  id,
  paradaId,
  rutaId,
  foto: new Blob([bytes], { type: 'image/jpeg' }),
  miniatura: new Blob([bytes.subarray(0, 100)], { type: 'image/jpeg' }),
  tomadaEn: 1000,
});

const datos: DatosLocales = {
  rutas: [ruta(1, 'Ruta A', 100), ruta(2, 'Ruta B', 200)],
  paradas: [parada(10, 1, 1), parada(11, 2), parada(12, 2)],
  evidencias: [evidencia(5, 10, 1)],
  ubicaciones: [{ clave: 'cl 1 2 3|envigado', lat: 6.17, lng: -75.59, precision: 'exacta', actualizadaEn: 1 }],
  lugares: [],
};

describe('respaldo', () => {
  it('las fotos pasan a texto y vuelven iguales', async () => {
    const b64 = await blobABase64(new Blob([bytes]));
    const vuelta = new Uint8Array(await base64ABlob(b64, 'image/jpeg').arrayBuffer());
    expect(vuelta).toEqual(bytes);
  });

  it('se guarda y se vuelve a leer completo', async () => {
    const r = await armarRespaldo(datos, true, 5000);
    const leido = leerRespaldo(JSON.stringify(r));
    expect(leido.rutas).toHaveLength(2);
    expect(leido.paradas).toHaveLength(3);
    expect(leido.evidencias[0].foto.tipo).toBe('image/jpeg');
    const foto = new Uint8Array(await base64ABlob(leido.evidencias[0].foto.base64, 'image/jpeg').arrayBuffer());
    expect(foto).toEqual(bytes);
    expect(leido.ubicaciones[0].clave).toBe('cl 1 2 3|envigado');
  });

  it('sin fotos deja el contador de fotos en cero', async () => {
    const r = await armarRespaldo(datos, false, 5000);
    expect(r.evidencias).toHaveLength(0);
    expect(r.incluyeFotos).toBe(false);
    expect(r.paradas.every((p) => p.fotos === 0)).toBe(true);
  });

  it('rechaza archivos que no son respaldos', async () => {
    expect(() => leerRespaldo('hola')).toThrow(/no es un respaldo/);
    expect(() => leerRespaldo('{"filas":[]}')).toThrow(/no es un respaldo/);
    const r = await armarRespaldo(datos, false, 5000);
    expect(() => leerRespaldo(JSON.stringify({ ...r, version: 99 }))).toThrow(/versión más nueva/);
    expect(() => leerRespaldo(JSON.stringify({ ...r, paradas: undefined }))).toThrow(/falta "paradas"/);
    expect(() => leerRespaldo(JSON.stringify({ ...r, rutas: [{ nombre: 1 }] }))).toThrow(/dañado/);
  });

  it('no duplica las rutas que ya están en el celular', async () => {
    const r = await armarRespaldo(datos, true, 5000);
    const plan = planRestauracion(r, [{ nombre: 'Ruta A', creadaEn: 100 }]);
    expect(plan.nuevas.map((x) => x.nombre)).toEqual(['Ruta B']);
    expect(plan.repetidas.map((x) => x.nombre)).toEqual(['Ruta A']);
    expect(plan.paradas).toBe(2);
    expect(plan.fotos).toBe(0);

    const todo = planRestauracion(r, []);
    expect(todo.nuevas).toHaveLength(2);
    expect(todo.paradas).toBe(3);
    expect(todo.fotos).toBe(1);
  });

  it('recuerda hacer respaldo cada semana', () => {
    const dia = 24 * 60 * 60 * 1000;
    expect(respaldoVencido(null, 10 * dia)).toBe(true);
    expect(respaldoVencido(5 * dia, 10 * dia)).toBe(false);
    expect(respaldoVencido(2 * dia, 10 * dia)).toBe(true);
  });
});
