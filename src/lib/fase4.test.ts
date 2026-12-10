import { describe, expect, it } from 'vitest';
import { reconstruirFilas, type TrozoTexto } from './pdfTabla';
import { filasIAaTabla, interpretarRespuesta, ordenarModelos } from './ia';
import { detectarFilaEncabezados, proponerMapeo } from './columnas';
import { agruparParadas, leerFilas } from './agrupar';

/** Arma trozos de texto como los entrega pdf.js: una lista de [texto, x] por renglón. */
function pagina(renglones: [string, number][][], { y0 = 800, interlineado = 14, pagina: n = 1 } = {}): TrozoTexto[] {
  return renglones.flatMap((r, i) =>
    r.map(([texto, x]) => ({ texto, x, y: y0 - i * interlineado, ancho: texto.length * 5, alto: 10, pagina: n })),
  );
}

describe('tabla desde un PDF con texto', () => {
  const encabezado: [string, number][] = [
    ['Destinatario', 40],
    ['Teléfono', 200],
    ['Ciudad', 290],
    ['Dirección', 370],
  ];

  it('reconstruye filas y columnas usando el encabezado', () => {
    const filas = reconstruirFilas(
      pagina([
        [['LISTADO DE ENVÍOS DICIEMBRE', 150]], // título: se ignora
        encabezado,
        [['ANA PRUEBA', 40], ['3001112233', 200], ['ENVIGADO', 290], ['CALLE 12A # 34B - 56 SUR', 370]],
        [['LUIS PRUEBA', 40], ['3002223344', 200], ['ITAGUI', 290], ['CARRERA 50 # 50 - 15', 370]],
      ]),
    );
    expect(filas).toEqual([
      ['Destinatario', 'Teléfono', 'Ciudad', 'Dirección'],
      ['ANA PRUEBA', '3001112233', 'ENVIGADO', 'CALLE 12A # 34B - 56 SUR'],
      ['LUIS PRUEBA', '3002223344', 'ITAGUI', 'CARRERA 50 # 50 - 15'],
    ]);
  });

  it('une palabras sueltas de una misma celda y deja vacías las celdas sin texto', () => {
    const filas = reconstruirFilas(
      pagina([
        encabezado,
        // pdf.js a veces parte el texto en varios trozos pegados
        [['ANA', 40], ['PRUEBA', 58], ['ENVIGADO', 290], ['CALLE', 370], ['1 # 2 - 3', 400]],
      ]),
    );
    expect(filas[1]).toEqual(['ANA PRUEBA', '', 'ENVIGADO', 'CALLE 1 # 2 - 3']);
  });

  it('junta una dirección que sigue en el renglón de abajo', () => {
    const filas = reconstruirFilas(
      pagina([
        encabezado,
        [['ANA PRUEBA', 40], ['3001112233', 200], ['ENVIGADO', 290], ['CALLE 12A # 34B - 56 SUR,', 370]],
        [['APTO 101 EDIFICIO EJEMPLO', 370]],
        [['LUIS PRUEBA', 40], ['3002223344', 200], ['ITAGUI', 290], ['CARRERA 50 # 50 - 15', 370]],
      ]),
    );
    expect(filas).toHaveLength(3);
    expect(filas[1][3]).toBe('CALLE 12A # 34B - 56 SUR, APTO 101 EDIFICIO EJEMPLO');
  });

  it('omite el encabezado repetido en la página siguiente', () => {
    const trozos = [
      ...pagina([encabezado, [['ANA PRUEBA', 40], ['300', 200], ['ENVIGADO', 290], ['CALLE 1 # 2 - 3', 370]]]),
      ...pagina([encabezado, [['LUIS PRUEBA', 40], ['300', 200], ['ITAGUI', 290], ['CALLE 4 # 5 - 6', 370]]], {
        pagina: 2,
      }),
    ];
    const filas = reconstruirFilas(trozos);
    expect(filas.map((f) => f[0])).toEqual(['Destinatario', 'ANA PRUEBA', 'LUIS PRUEBA']);
  });
});

describe('lectura con IA', () => {
  it('entiende el JSON aunque venga envuelto en texto', () => {
    const r = interpretarRespuesta(
      'Aquí está:\n```json\n{"filas":[{"nombre":"ANA PRUEBA","telefono":"300 111 2233","ciudad":"ENVIGADO","direccion":"CALLE 1 # 2 - 3"}]}\n```',
    );
    expect(r).toEqual([
      { nombre: 'ANA PRUEBA', documento: '', telefono: '300 111 2233', ciudad: 'ENVIGADO', zona: '', direccion: 'CALLE 1 # 2 - 3' },
    ]);
  });

  it('acepta una lista directa y descarta filas vacías', () => {
    const r = interpretarRespuesta('[{"nombre":"A","direccion":"X"},{"nombre":"","direccion":""}]');
    expect(r).toHaveLength(1);
  });

  it('avisa si la respuesta no es una tabla', () => {
    expect(() => interpretarRespuesta('No puedo leer la imagen')).toThrow(/no devolvió una tabla/);
  });

  it('lo leído por la IA pasa por la misma agrupación que un Excel', () => {
    const tabla = filasIAaTabla([
      { nombre: 'ANA PRUEBA', documento: '1', telefono: '3001112233', ciudad: 'ENVIGADO', zona: '', direccion: 'CALLE 1 # 2 - 3' },
      { nombre: 'ANA PRUEBA', documento: '1', telefono: '3004445566', ciudad: 'ENVIGADO', zona: '', direccion: 'CALLE 1 # 2 - 3' },
    ]);
    expect(detectarFilaEncabezados(tabla)).toBe(0);
    const mapeo = proponerMapeo(tabla[0]);
    const paradas = agruparParadas(leerFilas(tabla, mapeo, 1, tabla.map((_, i) => i + 1)));
    expect(paradas).toHaveLength(1);
    expect(paradas[0].sobres).toBe(2);
    expect(paradas[0].telefonos).toHaveLength(2);
  });

  it('pone primero los modelos recomendados', () => {
    expect(ordenarModelos(['otro-modelo', 'qwen/qwen3.6-27b', 'qwen/qwen3.8-27b'], ['qwen/qwen3.8-27b', 'qwen/qwen3.6-27b'])).toEqual([
      'qwen/qwen3.8-27b',
      'qwen/qwen3.6-27b',
      'otro-modelo',
    ]);
  });
});
