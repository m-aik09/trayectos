import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { claveUbicacion, confirmarDireccion, db, editarParada, guardarUbicacion, type Parada } from '../db';
import { describirConfirmada, direccionAUbicar, extraerCoordenadas, interpretarConfirmada } from './direccionConfirmada';
import { enlaceWhatsApp, esCelular } from './telefono';
import { armarMensaje, MENSAJE_PREDETERMINADO } from './whatsapp';

// Coordenadas y datos inventados (centro de Envigado aproximado).
const ENVIGADO = { lat: 6.175294, lng: -75.591576 };

describe('coordenadas pegadas por el usuario', () => {
  it.each([
    ['6.175294, -75.591576'],
    ['6.175294,-75.591576'],
    ['6.175294 -75.591576'],
    ['https://maps.google.com/maps?q=6.175294%2C-75.591576&z=17&hl=es'],
    ['https://maps.google.com/?q=6.175294,-75.591576'],
    ['https://www.google.com/maps/search/?api=1&query=6.175294,-75.591576'],
    ['https://www.google.com/maps/@6.175294,-75.591576,17z'],
    ['https://www.google.com/maps/dir/?api=1&destination=6.175294,-75.591576'],
    ['https://waze.com/ul?ll=6.175294,-75.591576&navigate=yes'],
    ['geo:6.175294,-75.591576'],
    ['Mi ubicación: https://maps.google.com/?q=6.175294,-75.591576 ahí lo espero'],
    // Primero la longitud: se voltea porque así cae en Colombia.
    ['-75.591576, 6.175294'],
  ])('lee %s', (texto) => {
    expect(extraerCoordenadas(texto)).toEqual(ENVIGADO);
  });

  it('en un enlace de un lugar prefiere el punto exacto (!3d…!4d…) al centro de la vista (@)', () => {
    const url = 'https://www.google.com/maps/place/Parque/@6.17,-75.59,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d6.175294!4d-75.591576';
    expect(extraerCoordenadas(url)).toEqual(ENVIGADO);
  });

  it('lee grados, minutos y segundos (también con O de oeste)', () => {
    const p = extraerCoordenadas(`6°10'31.1"N 75°35'29.7"W`)!;
    expect(p.lat).toBeCloseTo(6.17531, 4);
    expect(p.lng).toBeCloseTo(-75.59158, 4);
    expect(extraerCoordenadas(`6°10'31.1"N 75°35'29.7"O`)).toEqual(p);
  });

  it('lee "6.1753° N, 75.5916° W"', () => {
    expect(extraerCoordenadas('6.1753° N, 75.5916° W')).toEqual({ lat: 6.1753, lng: -75.5916 });
  });

  it('no confunde una dirección con coordenadas', () => {
    expect(extraerCoordenadas('Calle 10 # 43A - 20, apto 301')).toBeNull();
    expect(extraerCoordenadas('Carrera 45 # 70 Sur - 10 Envigado')).toBeNull();
    expect(extraerCoordenadas('Diagonal 31 12-5')).toBeNull();
  });
});

describe('interpretar la dirección confirmada', () => {
  it('distingue coordenadas, enlace sin coordenadas y dirección escrita', () => {
    expect(interpretarConfirmada('6.175294, -75.591576')).toEqual({ tipo: 'coordenadas', punto: ENVIGADO });
    expect(interpretarConfirmada('mire https://maps.app.goo.gl/AbCdEf123 ')).toEqual({
      tipo: 'enlace',
      url: 'https://maps.app.goo.gl/AbCdEf123',
    });
    expect(interpretarConfirmada('  Carrera 43A # 10-20  ')).toEqual({ tipo: 'direccion', texto: 'Carrera 43A # 10-20' });
    expect(interpretarConfirmada('   ')).toBeNull();
    expect(interpretarConfirmada(undefined)).toBeNull();
  });

  it('la dirección a ubicar es la confirmada solo si es texto', () => {
    const base = { direccion: 'Calle 1 # 2-3' };
    expect(direccionAUbicar(base)).toBe('Calle 1 # 2-3');
    expect(direccionAUbicar({ ...base, direccionConfirmada: 'Carrera 5 # 6-7' })).toBe('Carrera 5 # 6-7');
    expect(direccionAUbicar({ ...base, direccionConfirmada: '6.175294, -75.591576' })).toBe('Calle 1 # 2-3');
  });

  it('para reportes describe cada tipo', () => {
    expect(describirConfirmada('6.175294,-75.591576')).toBe('Ubicación del cliente (6.175294, -75.591576)');
    expect(describirConfirmada('Carrera 5 # 6-7')).toBe('Carrera 5 # 6-7');
    expect(describirConfirmada('')).toBe('');
  });
});

describe('WhatsApp', () => {
  it('solo los celulares tienen botón de WhatsApp', () => {
    expect(esCelular('+573001234567')).toBe(true);
    expect(esCelular('+576044445566')).toBe(false);
    expect(esCelular('4445566')).toBe(false);
  });

  it('arma el enlace con el número sin "+" y el mensaje codificado', () => {
    expect(enlaceWhatsApp('+573001234567', 'Hola, ¿todo bien?')).toBe(
      'https://wa.me/573001234567?text=Hola%2C%20%C2%BFtodo%20bien%3F',
    );
  });

  it('reemplaza nombre, sobres y dirección en el mensaje', () => {
    const m = armarMensaje(MENSAJE_PREDETERMINADO, {
      nombre: 'ANA PÉREZ',
      sobres: 1,
      direccion: 'CALLE 10 # 43A - 20',
      ciudad: 'ENVIGADO',
    });
    expect(m).toContain('Hola Ana Pérez,');
    expect(m).toContain('esta es la dirección que tenemos: CALLE 10 # 43A - 20, Envigado. ¿Me confirma');
    expect(m).not.toMatch(/[{}]/);
    expect(armarMensaje('Hola {nombre}, tiene {sobres}.', { nombre: '', sobres: 3, direccion: '', ciudad: '' })).toBe(
      'Hola, tiene 3 sobres.',
    );
  });
});

describe('guardar la dirección confirmada', () => {
  let parada: Parada;

  beforeEach(async () => {
    await Promise.all([db.rutas.clear(), db.paradas.clear(), db.ubicaciones.clear()]);
    const datos = {
      rutaId: 1,
      nombre: 'CLIENTE',
      direccion: 'Calle 1 # 2-3',
      direccionesAlternas: [],
      telefonos: [],
      ciudad: 'ENVIGADO',
      zona: '',
      documento: '',
      sobres: 1,
      filas: [2],
      consultaWaze: '',
      estado: 'pendiente' as const,
    };
    await db.paradas.bulkAdd([
      { ...datos, orden: 0 },
      { ...datos, orden: 1, nombre: 'VECINO' },
    ] as unknown as Parada[]);
    parada = (await db.paradas.where('rutaId').equals(1).sortBy('orden'))[0];
    await guardarUbicacion(parada, { lat: 6.1, lng: -75.5 }, 'gps');
    parada = (await db.paradas.get(parada.id))!;
  });

  it('con coordenadas, quedan como ubicación de la parada y no se pisan con las de otra', async () => {
    await confirmarDireccion(parada, 'https://maps.google.com/?q=6.175294,-75.591576');
    let p = (await db.paradas.get(parada.id))!;
    expect(p).toMatchObject({ ...ENVIGADO, precision: 'cliente', direccionConfirmada: 'https://maps.google.com/?q=6.175294,-75.591576' });

    // Un GPS en la puerta del vecino (misma dirección del archivo) no cambia la del cliente.
    const vecino = (await db.paradas.where('rutaId').equals(1).sortBy('orden'))[1];
    await guardarUbicacion(vecino, { lat: 6.2, lng: -75.6 }, 'gps');
    p = (await db.paradas.get(parada.id))!;
    expect(p).toMatchObject({ ...ENVIGADO, precision: 'cliente' });

    // Corregir la dirección del archivo tampoco la borra.
    await editarParada(p, { ...p, direccion: 'Calle 9 # 9-9' });
    expect(await db.paradas.get(parada.id)).toMatchObject({ ...ENVIGADO, precision: 'cliente' });

    // Quitarla sí borra la ubicación que había enviado el cliente.
    await confirmarDireccion((await db.paradas.get(parada.id))!, '');
    p = (await db.paradas.get(parada.id))!;
    expect(p.direccionConfirmada).toBeUndefined();
    expect(p.lat).toBeUndefined();
    expect(p.precision).toBeUndefined();
  });

  it('con otra dirección, borra la ubicación vieja (aunque fuera GPS) y se ubica por la nueva', async () => {
    await confirmarDireccion(parada, 'Carrera 43A # 10-20');
    const p = (await db.paradas.get(parada.id))!;
    expect(p.direccionConfirmada).toBe('Carrera 43A # 10-20');
    expect(p.lat).toBeUndefined();
    expect(claveUbicacion(p)).toBe(claveUbicacion({ direccion: 'Carrera 43A # 10-20', ciudad: 'ENVIGADO' }));
  });

  it('con la misma dirección escrita distinto, conserva la ubicación', async () => {
    await confirmarDireccion(parada, 'CALLE 1 #2 - 3');
    expect(await db.paradas.get(parada.id)).toMatchObject({ lat: 6.1, lng: -75.5, precision: 'gps' });
  });

  it('marca la parada para sincronizar', async () => {
    await db.paradas.update(parada.id, { sucio: 0 });
    await confirmarDireccion((await db.paradas.get(parada.id))!, 'Carrera 43A # 10-20');
    expect((await db.paradas.get(parada.id))!.sucio).toBe(1);
  });
});
