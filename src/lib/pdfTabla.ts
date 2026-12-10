/**
 * Reconstruye una tabla a partir de los trozos de texto de un PDF (con su posición).
 * Un PDF no guarda "celdas": guarda textos sueltos con coordenadas. Aquí se agrupan en
 * líneas (misma altura), luego en celdas (huecos grandes entre textos) y, si hay una fila de
 * encabezados, cada celda se asigna a la columna del encabezado que tiene encima.
 */
import { detectarFilaEncabezados } from './columnas';
import { normalizarClave } from './texto';

export interface TrozoTexto {
  texto: string;
  /** Coordenadas del PDF: x crece a la derecha, y crece hacia arriba. */
  x: number;
  y: number;
  ancho: number;
  alto: number;
  pagina: number;
}

interface Celda {
  texto: string;
  x: number;
  fin: number;
}

interface Linea {
  pagina: number;
  y: number;
  alto: number;
  celdas: Celda[];
}

function mediana(valores: number[]): number {
  if (!valores.length) return 0;
  const v = [...valores].sort((a, b) => a - b);
  return v[Math.floor(v.length / 2)];
}

/** Agrupa los trozos en líneas y cada línea en celdas. */
export function agruparLineas(trozos: TrozoTexto[]): Linea[] {
  const utiles = trozos.filter((t) => t.texto.trim());
  const altoTipico = mediana(utiles.map((t) => t.alto)) || 10;
  const ordenados = [...utiles].sort((a, b) => a.pagina - b.pagina || b.y - a.y || a.x - b.x);

  const lineas: { pagina: number; y: number; trozos: TrozoTexto[] }[] = [];
  for (const t of ordenados) {
    const ultima = lineas.at(-1);
    if (ultima && ultima.pagina === t.pagina && Math.abs(ultima.y - t.y) <= altoTipico * 0.5) {
      ultima.trozos.push(t);
    } else {
      lineas.push({ pagina: t.pagina, y: t.y, trozos: [t] });
    }
  }

  return lineas.map((l) => {
    const trozosLinea = l.trozos.sort((a, b) => a.x - b.x);
    const celdas: Celda[] = [];
    for (const t of trozosLinea) {
      const previa = celdas.at(-1);
      const hueco = previa ? t.x - previa.fin : Infinity;
      if (previa && hueco < altoTipico * 0.9) {
        previa.texto += (hueco > altoTipico * 0.12 ? ' ' : '') + t.texto;
        previa.fin = Math.max(previa.fin, t.x + t.ancho);
      } else {
        celdas.push({ texto: t.texto, x: t.x, fin: t.x + t.ancho });
      }
    }
    for (const c of celdas) c.texto = c.texto.replace(/\s+/g, ' ').trim();
    return { pagina: l.pagina, y: l.y, alto: altoTipico, celdas: celdas.filter((c) => c.texto) };
  });
}

/** Filas de la tabla: la primera es la de encabezados si se encontró. */
export function reconstruirFilas(trozos: TrozoTexto[]): unknown[][] {
  const lineas = agruparLineas(trozos);
  const textos = lineas.map((l) => l.celdas.map((c) => c.texto));
  const iEnc = detectarFilaEncabezados(textos, 40);
  if (iEnc < 0) return textos;

  const encabezado = lineas[iEnc];
  const anclas = encabezado.celdas.map((c) => c.x);
  const claveEncabezado = normalizarClave(textos[iEnc].join(' '));
  const tolerancia = encabezado.alto * 1.5;

  const columnaDe = (x: number) => {
    let col = 0;
    anclas.forEach((a, i) => {
      if (a <= x + tolerancia) col = i;
    });
    return col;
  };

  const filas: { valores: string[]; linea: Linea }[] = [];
  for (let i = iEnc + 1; i < lineas.length; i++) {
    const l = lineas[i];
    // El encabezado puede repetirse en cada página.
    if (normalizarClave(l.celdas.map((c) => c.texto).join(' ')) === claveEncabezado) continue;
    const valores: string[] = anclas.map(() => '');
    for (const c of l.celdas) {
      const col = columnaDe(c.x);
      valores[col] = valores[col] ? `${valores[col]} ${c.texto}` : c.texto;
    }
    filas.push({ valores, linea: l });
  }

  // Celdas que ocupan dos renglones (p. ej. una dirección larga): una línea con pocas columnas
  // llenas, pegada a la anterior, se une a la fila anterior.
  const llenas = (v: string[]) => v.filter(Boolean).length;
  const tipico = mediana(filas.map((f) => llenas(f.valores)));
  const unidas: { valores: string[]; linea: Linea }[] = [];
  for (const f of filas) {
    const previa = unidas.at(-1);
    const pegada =
      previa && previa.linea.pagina === f.linea.pagina && previa.linea.y - f.linea.y <= f.linea.alto * 1.8;
    if (previa && pegada && tipico >= 3 && llenas(f.valores) <= Math.floor(tipico / 2)) {
      f.valores.forEach((v, i) => {
        if (v) previa.valores[i] = previa.valores[i] ? `${previa.valores[i]} ${v}` : v;
      });
      previa.linea = f.linea; // por si la celda sigue en un tercer renglón
    } else {
      unidas.push({ valores: [...f.valores], linea: f.linea });
    }
  }

  return [textos[iEnc], ...unidas.map((f) => f.valores)];
}
