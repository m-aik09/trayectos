import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { claveDireccion, consultaWaze, enlaceWaze, extraerNucleo } from './direccion';
import { formatearTelefono, normalizarTelefono, repararTelefonoYDocumento, separarTelefonos } from './telefono';
import { detectarFilaEncabezados, proponerMapeo } from './columnas';
import { agruparParadas, leerFilas } from './agrupar';
import { leerLibro } from './archivo';

describe('direcciones colombianas', () => {
  const casos: [string, string][] = [
    ['CARRERA 41A # 33B - 07 SUR, BARRIO EJEMPLO INTERIOR 101', 'kr 41a 33b 7 sur'],
    ['CALLE 12A # 34B - 56 SUR, APTO 101 EDIFICIO EJEMPLO BARRIO LAS FLORES | ZONA 2', 'cl 12a 34b 56 sur'],
    ['CARRERA 22 AA # 31 - 150 SUR, URBANIZACION EJEMPLO APTO 501', 'kr 22aa 31 150 sur'],
    ['CALLE 33 A # 61 A - 17, APT 202', 'cl 33a 61a 17'],
    ['Callé 54a#57-21 ITAGÜÍ BARRIO CENTRO', 'cl 54a 57 21'],
    ['Cl. 81 Sur #52-610, Unidad Ejemplo, La Estrella, Antioquia', 'cl 81 52 610 sur'],
    ['CALLE 72E # 44C - 85 SUR, UNIDAD EJEMPLO TORRE 3', 'cl 72e 44c 85 sur'],
    ['Cra 43 No 12-30', 'kr 43 12 30'],
    ['Carrera 15 Bis # 93 - 20', 'kr 15bis 93 20'],
  ];
  it.each(casos)('%s', (dir, clave) => {
    expect(extraerNucleo(dir)?.clave).toBe(clave);
  });

  it('no inventa una dirección cuando no la entiende', () => {
    expect(extraerNucleo('edificio Ejemplo, carrera 52a 4511 partamento 301')).toBeNull();
  });

  it('arma la búsqueda de Waze sin apartamento ni barrio', () => {
    expect(consultaWaze('CALLE 12A # 34B - 56 SUR, APTO 101 EDIFICIO EJEMPLO', 'ENVIGADO')).toBe(
      'Calle 12A #34B-56 Sur, Envigado, Colombia',
    );
    expect(enlaceWaze('Calle 1 #2-3, Itagui, Colombia')).toBe(
      'https://waze.com/ul?q=Calle%201%20%232-3%2C%20Itagui%2C%20Colombia&navigate=yes',
    );
  });

  it('dos formas de escribir la misma dirección dan la misma clave', () => {
    expect(claveDireccion('CALLE 12A # 34B - 56 SUR, APTO 101 EDIFICIO EJEMPLO BARRIO LAS FLORES | ZONA 2')).toBe(
      claveDireccion('CALLE 12A # 34B - 56 SUR, APTO 101 EDIFICIO EJEMPLO ➖ BARRIO LAS FLORES'),
    );
  });
});

describe('teléfonos', () => {
  it('normaliza a formato internacional', () => {
    expect(normalizarTelefono(573009998877)).toBe('+573009998877');
    expect(normalizarTelefono('3109998877')).toBe('+573109998877');
    expect(normalizarTelefono('')).toBeNull();
  });
  it('separa varios teléfonos en una celda', () => {
    expect(separarTelefonos('300 123 4567 / 310-765-4321')).toEqual(['+573001234567', '+573107654321']);
  });
  it('no pega dos números seguidos en uno inválido', () => {
    expect(separarTelefonos('3001234567 3107654321')).toEqual(['+573001234567', '+573107654321']);
    expect(separarTelefonos('300-123-4567-310-765-4321')).toEqual(['+573001234567', '+573107654321']);
    expect(separarTelefonos('(+57) 300 123 4567')).toEqual(['+573001234567']);
    expect(separarTelefonos('573001234567 - 604 444 5566')).toEqual(['+573001234567', '+576044445566']);
  });
  it('descarta restos y cédulas, y deja los fijos locales', () => {
    expect(separarTelefonos('3001234567.0')).toEqual(['+573001234567']);
    expect(separarTelefonos('1036123456')).toEqual([]);
    expect(separarTelefonos('1036123456 3001234567')).toEqual(['+573001234567']);
    expect(separarTelefonos('444 55 66')).toEqual(['4445566']);
    expect(separarTelefonos(573001112233)).toEqual(['+573001112233']);
  });
  it('arregla la cédula y el teléfono intercambiados', () => {
    expect(repararTelefonoYDocumento('1036123456', '3001234567')).toEqual({ telefono: '3001234567', documento: '1036123456' });
    expect(repararTelefonoYDocumento('', '300 123 4567')).toEqual({ telefono: '300 123 4567', documento: '' });
    expect(repararTelefonoYDocumento('3001234567', '3001234567')).toEqual({ telefono: '3001234567', documento: '' });
    expect(repararTelefonoYDocumento('3001234567', '1036123456')).toEqual({ telefono: '3001234567', documento: '1036123456' });
    expect(repararTelefonoYDocumento('3001234567', '43123456')).toEqual({ telefono: '3001234567', documento: '43123456' });
  });
  it('formatea para mostrar', () => {
    expect(formatearTelefono('+573009998877')).toBe('300 999 8877');
  });
});

// Estructura igual a la del ejemplo: columnas vacías antes y una columna sin título.
const ejemplo: unknown[][] = [
  ['', '', 'Destinatario', 'C.I. destinatario', 'Teléfono dest.', 'Ciudad', '', 'Dirección'],
  ['', '', 'ANA PRUEBA UNO', '111', 573001112233, 'ENVIGADO', 'ENVIGADO', 'CALLE 12A # 34B - 56 SUR, APTO 101 | ZONA 2'],
  ['', '', 'ANA PRUEBA UNO', '111', 573004445566, 'ENVIGADO', 'ENVIGADO', 'CALLE 12A # 34B - 56 SUR, APTO 101 ➖ BARRIO LAS FLORES'],
  ['', '', 'LUIS PRUEBA DOS', '222', 573001234567, 'ITAGUI', 'ITAGUI', 'CALLE 33 A # 61 A - 17, APT 202'],
  ['', '', 'JUAN PRUEBA TRES', '333', 573111111111, 'SABANETA', 'SABANETA', 'CALLE 71 # 42D - 48 SUR, APTO 703'],
  ['', '', 'JUAN PRUEBA TRES', '333', 573222222222, 'SABANETA', 'SABANETA', 'CALLE 71 # 42D - 48 SUR, APTO 703'],
  ['', '', 'JUAN PRUEBA TRES', '333', 573333333333, 'SABANETA', 'SABANETA', 'CALLE 71 # 42D - 48 SUR, APTO 703'],
  ['', '', 'MARIA PRUEBA', '444', 573005556677, 'ENVIGADO', 'ENVIGADO', 'CARRERA 41A # 33B - 07 SUR'],
];

describe('importación', () => {
  it('detecta encabezados y columnas', () => {
    expect(detectarFilaEncabezados(ejemplo)).toBe(0);
    expect(proponerMapeo(ejemplo[0])).toEqual({
      nombre: 2,
      documento: 3,
      telefono: 4,
      ciudad: 5,
      zona: -1,
      direccion: 7,
    });
  });

  it('agrupa repetidos en sobres y junta por zona', () => {
    const mapeo = proponerMapeo(ejemplo[0]);
    const filas = leerFilas(ejemplo, mapeo, 1, ejemplo.map((_, i) => i + 1));
    const paradas = agruparParadas(filas);

    expect(paradas.map((p) => [p.nombre, p.sobres])).toEqual([
      ['ANA PRUEBA UNO', 2],
      ['MARIA PRUEBA', 1], // misma zona (Envigado) que la primera
      ['LUIS PRUEBA DOS', 1],
      ['JUAN PRUEBA TRES', 3],
    ]);
    const ana = paradas[0];
    expect(ana.direccion).toBe('CALLE 12A # 34B - 56 SUR, APTO 101 | ZONA 2');
    expect(ana.direccionesAlternas).toEqual(['CALLE 12A # 34B - 56 SUR, APTO 101 ➖ BARRIO LAS FLORES']);
    expect(ana.telefonos).toEqual(['+573001112233', '+573004445566']);
    expect(ana.filas).toEqual([2, 3]);
    expect(paradas[3].telefonos).toHaveLength(3);
  });

  it('lee un Excel real y reconoce filas ocultas por filtro', () => {
    const hoja = XLSX.utils.aoa_to_sheet(ejemplo);
    hoja['!rows'] = [];
    hoja['!rows'][3] = { hidden: true };
    const libro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(libro, hoja, 'Envios');
    const bytes = XLSX.write(libro, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

    const [leida] = leerLibro(bytes);
    expect(leida.nombre).toBe('Envios');
    expect(leida.letras[2]).toBe('C');
    expect(leida.filas[1][4]).toBe(573001112233);
    expect(leida.ocultas[3]).toBe(true);
    expect(leida.ocultas[2]).toBe(false);
  });
});
