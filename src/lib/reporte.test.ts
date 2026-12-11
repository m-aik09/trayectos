import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { PDFDocument } from 'pdf-lib';
import type { EstadoParada, Parada, Ruta } from '../db';
import { fechaHora, filasParadas, libroReporte, nombreArchivo, resumenReporte, textoResumen, COLUMNAS_PARADAS } from './reporte';
import { crearPdfReporte, textoPdf, type FotoPdf } from './reportePdf';

// Datos inventados.
const ruta: Ruta = {
  id: 1,
  nombre: 'Ruta Envigado – Diciembre',
  creadaEn: Date.UTC(2026, 11, 10, 12, 0),
  archivo: 'ejemplo.xlsx',
  totalParadas: 4,
  totalSobres: 6,
};

let siguienteId = 1;
function parada(estado: EstadoParada, extra: Partial<Parada> = {}): Parada {
  const id = siguienteId++;
  return {
    id,
    rutaId: 1,
    orden: id,
    nombre: `CLIENTE DE PRUEBA ${id}`,
    direccion: `Calle ${10 + id} # 20-30`,
    direccionesAlternas: [],
    telefonos: ['+573001234567'],
    ciudad: 'ENVIGADO',
    zona: 'SAN ANTONIO DE PRADO',
    documento: `1000${id}`,
    sobres: 1,
    filas: [id + 1],
    consultaWaze: '',
    estado,
    ...extra,
  };
}

const paradas = [
  parada('entregado', { sobres: 2, fotos: 1, actualizadoEn: Date.UTC(2026, 11, 10, 15, 30) }),
  parada('no_entregado', { motivo: 'Cliente ausente', nota: 'Volver   en la tarde\n2° piso', actualizadoEn: Date.UTC(2026, 11, 10, 16) }),
  parada('reprogramado', { motivo: 'El cliente pidió otro día' }),
  parada('no_entregado', { motivo: 'Cliente ausente' }),
  parada('pendiente', { sobres: 2 }),
];
const generadoEn = Date.UTC(2026, 11, 10, 22, 0); // 5:00 p. m. en Colombia

describe('resumen del reporte', () => {
  it('cuenta estados, sobres, fotos y motivos', () => {
    const r = resumenReporte(paradas);
    expect(r).toMatchObject({
      paradas: 5,
      sobres: 7,
      entregadas: 1,
      sobresEntregados: 2,
      noEntregadas: 2,
      reprogramadas: 1,
      novedades: 3,
      pendientes: 1,
      fotos: 1,
    });
    expect(r.motivos[0]).toEqual({ estado: 'no_entregado', motivo: 'Cliente ausente', paradas: 2 });
    expect(r.motivos).toHaveLength(2);
  });

  it('usa la hora de Colombia', () => {
    // 03:00 UTC del 11 de diciembre todavía es 10 de diciembre en Colombia.
    expect(nombreArchivo(ruta, Date.UTC(2026, 11, 11, 3, 0), 'pdf')).toBe('reporte-ruta-envigado-diciembre-2026-12-10.pdf');
    expect(fechaHora(generadoEn)).toMatch(/10\/12\/(20)?26/);
    expect(fechaHora(generadoEn)).toMatch(/5:00/);
    expect(nombreArchivo({ nombre: '¡¡!!' }, generadoEn, 'xlsx')).toBe('reporte-ruta-2026-12-10.xlsx');
  });
});

describe('texto para WhatsApp', () => {
  const texto = textoResumen(ruta, paradas, generadoEn);

  it('trae totales, novedades con motivo y pendientes con su número de parada', () => {
    expect(texto).toContain('*Reporte de ruta: Ruta Envigado – Diciembre*');
    expect(texto).toContain('Entregadas: 1 de 5 paradas (2 de 7 sobres)');
    expect(texto).toContain('No entregadas: 2');
    expect(texto).toContain('Reprogramadas: 1');
    expect(texto).toContain('2. CLIENTE DE PRUEBA');
    expect(texto).toContain('No entregado: Cliente ausente (Volver en la tarde 2° piso)');
    expect(texto).toMatch(/\*Pendientes\*\n5\. CLIENTE DE PRUEBA \d+ — Calle/);
  });

  it('no muestra secciones vacías', () => {
    const solo = textoResumen(ruta, [parada('entregado')], generadoEn);
    expect(solo).not.toContain('Novedades');
    expect(solo).not.toContain('Pendientes');
  });
});

describe('Excel del reporte', () => {
  it('tiene hoja de resumen y una fila por parada', () => {
    const datos = XLSX.write(libroReporte(ruta, paradas, generadoEn), { type: 'array', bookType: 'xlsx' });
    const libro = XLSX.read(datos);
    expect(libro.SheetNames).toEqual(['Resumen', 'Paradas']);

    const filas = XLSX.utils.sheet_to_json<(string | number)[]>(libro.Sheets.Paradas, { header: 1 });
    expect(filas[0]).toEqual([...COLUMNAS_PARADAS]);
    expect(filas).toHaveLength(6);
    const col = (nombre: (typeof COLUMNAS_PARADAS)[number]) => COLUMNAS_PARADAS.indexOf(nombre);
    expect(filas[2][col('Estado')]).toBe('No entregado');
    expect(filas[2][col('Motivo')]).toBe('Cliente ausente');
    expect(filas[1][col('Sobres')]).toBe(2);
    expect(filas[1][col('Ciudad')]).toBe('Envigado');
    expect(String(filas[1][col('Teléfonos')])).toContain('300');
    // La hora solo aparece cuando la parada ya se atendió.
    expect(filas[1][col('Hora del estado')]).toMatch(/10\/12/);
    expect(filas[5][col('Hora del estado')] ?? '').toBe('');

    const resumen = XLSX.utils.sheet_to_json<(string | number)[]>(libro.Sheets.Resumen, { header: 1 });
    expect(resumen).toContainEqual(['Sobres entregados', 2]);
    expect(resumen).toContainEqual(['No entregado: Cliente ausente', 2]);
  });

  it('el documento y el teléfono quedan como texto (no se pierden ceros)', () => {
    const [fila] = filasParadas([parada('entregado', { documento: '0012345' })]);
    expect(fila[COLUMNAS_PARADAS.indexOf('Documento')]).toBe('0012345');
  });
});

/** JPEG mínimo de 24×32: pdf-lib solo lee la cabecera para incrustarlo. */
function jpegFalso(): Uint8Array {
  return new Uint8Array([
    0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x20, 0x00, 0x18, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03,
    0x11, 0x01, 0xff, 0xd9,
  ]);
}

describe('PDF del reporte', () => {
  it('quita lo que las fuentes del PDF no pueden mostrar', () => {
    expect(textoPdf('Peña “Ñandú” – 3:45 p. m. 📦✅')).toBe('Peña “Ñandú” – 3:45 p. m.');
    expect(textoPdf('Ő\tŐ')).toBe('O O');
    expect(textoPdf('línea 1\nlínea 2')).toBe('línea 1\nlínea 2');
  });

  it('se genera con fotos, notas raras y muchas paradas', async () => {
    const muchas = [
      ...paradas,
      parada('entregado', { nota: '📦 Recibió la portería ✅ ' + 'x'.repeat(300), fotos: 4 }),
      ...Array.from({ length: 40 }, () => parada('entregado')),
    ];
    const conFotos = muchas[5];
    const fotos = new Map<number, FotoPdf[]>([
      [conFotos.id, Array.from({ length: 4 }, (_, i) => ({ bytes: jpegFalso(), tomadaEn: generadoEn - i * 60_000 }))],
    ]);
    const avances: number[] = [];
    const bytes = await crearPdfReporte({ ruta, paradas: muchas, fotos, generadoEn, alAvanzar: (h) => avances.push(h) });

    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThan(2);
    expect(doc.getTitle()).toBe('Reporte de ruta: Ruta Envigado – Diciembre');
    expect(avances.at(-1)).toBe(4);
  });

  it('solo atendidas sin ninguna atendida da un PDF de una página', async () => {
    const bytes = await crearPdfReporte({
      ruta,
      paradas: [parada('pendiente')],
      fotos: new Map(),
      generadoEn,
      soloAtendidas: true,
    });
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
  });
});
