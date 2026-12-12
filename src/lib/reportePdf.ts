/** PDF del reporte de una ruta, con las fotos de evidencia. Se genera en el teléfono con pdf-lib. */
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type RGB } from 'pdf-lib';
import type { EstadoParada, Parada, Ruta } from '../db';
import { describirConfirmada } from './direccionConfirmada';
import { ESTADOS } from './estados';
import { estadoConMotivo, fechaHora, fechaLarga, lugar, resumenReporte, telefonosLegibles } from './reporte';

export interface FotoPdf {
  /** JPEG ya reducido. */
  bytes: Uint8Array;
  tomadaEn: number;
}

export interface DatosPdf {
  ruta: Ruta;
  /** Todas las paradas de la ruta, en orden de visita (el número de cada una sale de aquí). */
  paradas: Parada[];
  /** Fotos por id de parada. */
  fotos: Map<number, FotoPdf[]>;
  generadoEn: number;
  /** Solo entregadas y novedades (sin las pendientes). */
  soloAtendidas?: boolean;
  alAvanzar?: (hechas: number, total: number) => void;
}

// ---------- Texto compatible con las fuentes estándar del PDF ----------

const EXTRAS_WINANSI = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';

function codificable(c: string) {
  const n = c.codePointAt(0)!;
  return n === 10 || (n >= 0x20 && n <= 0x7e) || (n >= 0xa0 && n <= 0xff) || EXTRAS_WINANSI.includes(c);
}

/**
 * Las fuentes estándar del PDF solo tienen los caracteres de Windows-1252 (con tildes y ñ).
 * Lo demás se cambia por su letra base si la tiene, y si no (emojis) se quita.
 */
export function textoPdf(s: string): string {
  let r = '';
  for (const c of s.replace(/[^\S\n]+/g, ' ')) {
    if (codificable(c)) r += c;
    else {
      const base = c.normalize('NFD').replace(/\p{M}/gu, '');
      if (base !== c && [...base].every(codificable)) r += base;
    }
  }
  return r.replace(/ {2,}/g, ' ').trim();
}

/** Parte un texto en líneas que caben en `ancho`. */
export function partirLineas(texto: string, fuente: PDFFont, tam: number, ancho: number): string[] {
  const lineas: string[] = [];
  for (const parrafo of textoPdf(texto).split('\n')) {
    let linea = '';
    for (const palabra of parrafo.split(' ').filter(Boolean)) {
      const prueba = linea ? `${linea} ${palabra}` : palabra;
      if (fuente.widthOfTextAtSize(prueba, tam) <= ancho) {
        linea = prueba;
        continue;
      }
      if (linea) lineas.push(linea);
      // Palabra más larga que la línea (p. ej. una dirección sin espacios): se corta.
      let resto = palabra;
      while (resto.length > 1 && fuente.widthOfTextAtSize(resto, tam) > ancho) {
        let k = resto.length - 1;
        while (k > 1 && fuente.widthOfTextAtSize(resto.slice(0, k), tam) > ancho) k--;
        lineas.push(resto.slice(0, k));
        resto = resto.slice(k);
      }
      linea = resto;
    }
    lineas.push(linea);
  }
  return lineas;
}

// ---------- Diseño ----------

const A4: [number, number] = [595.28, 841.89];
const MARGEN = 40;
const ANCHO = A4[0] - 2 * MARGEN;
const ABAJO = 44; // espacio reservado para el pie de página

const color = (hex: string): RGB =>
  rgb(parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255);

const C = {
  primario: color('#0f766e'),
  texto: color('#1f2933'),
  secundario: color('#5f6c7b'),
  borde: color('#dde3ea'),
  fondo: color('#f4f6f8'),
  blanco: rgb(1, 1, 1),
};
const COLOR_ESTADO: Record<EstadoParada, RGB> = {
  entregado: color('#15803d'),
  no_entregado: color('#c62828'),
  reprogramado: color('#b45309'),
  pendiente: C.secundario,
};

interface Estilo {
  tam?: number;
  negrita?: boolean;
  color?: RGB;
  x?: number;
  ancho?: number;
  interlinea?: number;
}

class Hoja {
  pagina!: PDFPage;
  y = 0;

  constructor(
    private doc: PDFDocument,
    readonly normal: PDFFont,
    readonly negrita: PDFFont,
  ) {
    this.nuevaPagina();
  }

  nuevaPagina() {
    this.pagina = this.doc.addPage(A4);
    this.y = A4[1] - MARGEN;
  }

  /** Pasa a una página nueva si no caben `alto` puntos más. */
  asegurar(alto: number) {
    if (this.y - alto < ABAJO) this.nuevaPagina();
  }

  escribir(texto: string, e: Estilo = {}) {
    const tam = e.tam ?? 9.5;
    const fuente = e.negrita ? this.negrita : this.normal;
    const alto = tam * (e.interlinea ?? 1.32);
    for (const linea of partirLineas(texto, fuente, tam, e.ancho ?? ANCHO)) {
      this.asegurar(alto);
      this.pagina.drawText(linea, { x: e.x ?? MARGEN, y: this.y - tam, size: tam, font: fuente, color: e.color ?? C.texto });
      this.y -= alto;
    }
  }

  /** "Dirección:  Calle 12 # 34-56" con la etiqueta en una columna fija. */
  campo(etiqueta: string, valor: string) {
    if (!valor.trim()) return;
    const tam = 9.5;
    const columna = 66;
    const alto = tam * 1.32;
    this.asegurar(alto);
    this.pagina.drawText(textoPdf(etiqueta), { x: MARGEN, y: this.y - tam, size: tam - 0.5, font: this.negrita, color: C.secundario });
    this.escribir(valor, { tam, x: MARGEN + columna, ancho: ANCHO - columna });
  }

  linea(grosor = 0.6, c = C.borde) {
    this.pagina.drawLine({ start: { x: MARGEN, y: this.y }, end: { x: MARGEN + ANCHO, y: this.y }, thickness: grosor, color: c });
  }
}

// ---------- Generación ----------

export async function crearPdfReporte(d: DatosPdf): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const titulo = `Reporte de ruta: ${d.ruta.nombre}`;
  doc.setTitle(textoPdf(titulo));
  doc.setCreator('App Trayectos');
  doc.setProducer('App Trayectos');
  doc.setLanguage('es-CO');
  doc.setCreationDate(new Date(d.generadoEn));

  const hoja = new Hoja(doc, await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold));
  const r = resumenReporte(d.paradas);

  // Encabezado
  const altoBanda = 74;
  hoja.pagina.drawRectangle({ x: 0, y: A4[1] - altoBanda, width: A4[0], height: altoBanda, color: C.primario });
  hoja.y = A4[1] - 22;
  hoja.escribir('Reporte de entrega', { tam: 20, negrita: true, color: C.blanco });
  hoja.escribir(d.ruta.nombre, { tam: 12, color: C.blanco });
  hoja.y = A4[1] - altoBanda - 14;
  hoja.escribir(`${fechaLarga(d.generadoEn)} · generado ${fechaHora(d.generadoEn)}`, { tam: 9, color: C.secundario });
  if (d.ruta.archivo) hoja.escribir(`Archivo: ${d.ruta.archivo}`, { tam: 9, color: C.secundario });
  hoja.y -= 10;

  // Cajas de resumen
  const cajas: [string, string, RGB][] = [
    [`${r.entregadas}/${r.paradas}`, 'paradas entregadas', COLOR_ESTADO.entregado],
    [`${r.sobresEntregados}/${r.sobres}`, 'sobres entregados', COLOR_ESTADO.entregado],
    [String(r.novedades), 'novedades', r.novedades ? COLOR_ESTADO.no_entregado : C.secundario],
    [String(r.pendientes), 'pendientes', C.secundario],
  ];
  const separacion = 8;
  const anchoCaja = (ANCHO - separacion * (cajas.length - 1)) / cajas.length;
  const altoCaja = 50;
  cajas.forEach(([valor, etiqueta, c], i) => {
    const x = MARGEN + i * (anchoCaja + separacion);
    hoja.pagina.drawRectangle({ x, y: hoja.y - altoCaja, width: anchoCaja, height: altoCaja, color: C.fondo });
    const ancho = hoja.negrita.widthOfTextAtSize(valor, 18);
    hoja.pagina.drawText(valor, { x: x + (anchoCaja - ancho) / 2, y: hoja.y - 26, size: 18, font: hoja.negrita, color: c });
    const anchoEt = hoja.normal.widthOfTextAtSize(etiqueta, 8);
    hoja.pagina.drawText(etiqueta, { x: x + (anchoCaja - anchoEt) / 2, y: hoja.y - 41, size: 8, font: hoja.normal, color: C.secundario });
  });
  hoja.y -= altoCaja + 14;

  if (r.noEntregadas || r.reprogramadas) {
    hoja.escribir(
      `No entregadas: ${r.noEntregadas} · Reprogramadas: ${r.reprogramadas} · Fotos de evidencia: ${r.fotos}`,
      { tam: 9, color: C.secundario },
    );
  } else if (r.fotos) {
    hoja.escribir(`Fotos de evidencia: ${r.fotos}`, { tam: 9, color: C.secundario });
  }

  if (r.motivos.length) {
    hoja.y -= 6;
    hoja.escribir('Motivos de las novedades', { tam: 11, negrita: true });
    for (const m of r.motivos) {
      hoja.escribir(`•  ${ESTADOS[m.estado].etiqueta}: ${m.motivo} — ${m.paradas}`, { tam: 9.5, x: MARGEN + 6, ancho: ANCHO - 6 });
    }
  }

  // Detalle por parada
  const incluidas = d.paradas
    .map((parada, i) => ({ parada, numero: i + 1 }))
    .filter(({ parada }) => !d.soloAtendidas || parada.estado !== 'pendiente');
  const totalFotos = incluidas.reduce((s, { parada }) => s + (d.fotos.get(parada.id)?.length ?? 0), 0);
  let fotosHechas = 0;
  d.alAvanzar?.(0, totalFotos);

  hoja.y -= 12;
  hoja.asegurar(60);
  hoja.escribir(d.soloAtendidas ? 'Detalle de las paradas atendidas' : 'Detalle por parada', { tam: 13, negrita: true });
  hoja.y -= 2;
  hoja.linea(1, C.primario);
  hoja.y -= 10;

  if (!incluidas.length) {
    hoja.escribir('Todavía no hay paradas atendidas.', { color: C.secundario });
  }

  for (const { parada: p, numero } of incluidas) {
    hoja.asegurar(64);

    // Estado a la derecha, nombre a la izquierda.
    const estado = textoPdf(ESTADOS[p.estado].etiqueta.toUpperCase());
    const anchoEstado = hoja.negrita.widthOfTextAtSize(estado, 9);
    const yCabecera = hoja.y;
    hoja.pagina.drawText(estado, {
      x: MARGEN + ANCHO - anchoEstado,
      y: yCabecera - 10,
      size: 9,
      font: hoja.negrita,
      color: COLOR_ESTADO[p.estado],
    });
    if (p.actualizadoEn && p.estado !== 'pendiente') {
      const hora = textoPdf(fechaHora(p.actualizadoEn));
      const anchoHora = hoja.normal.widthOfTextAtSize(hora, 7.5);
      hoja.pagina.drawText(hora, { x: MARGEN + ANCHO - anchoHora, y: yCabecera - 20, size: 7.5, font: hoja.normal, color: C.secundario });
    }
    hoja.escribir(`${numero}. ${p.nombre || '(sin nombre)'}`, { tam: 11, negrita: true, ancho: ANCHO - 120 });
    hoja.y = Math.min(hoja.y, yCabecera - 22) + 4;

    hoja.campo('Dirección', p.direccion);
    if (p.direccionConfirmada?.trim()) hoja.campo('Confirmada', describirConfirmada(p.direccionConfirmada));
    if (p.direccionesAlternas.length) hoja.campo('Otras dir.', p.direccionesAlternas.join(' / '));
    hoja.campo('Lugar', lugar(p));
    hoja.campo('Teléfono', telefonosLegibles(p));
    hoja.campo('Documento', p.documento);
    hoja.campo('Sobres', String(p.sobres));
    if (p.estado === 'no_entregado' || p.estado === 'reprogramado') hoja.campo('Novedad', estadoConMotivo(p));
    if (p.nota?.trim()) hoja.campo('Nota', p.nota.trim());

    const fotos = d.fotos.get(p.id) ?? [];
    if (fotos.length) {
      hoja.y -= 4;
      const columnas = 3;
      const sep = 8;
      const anchoCelda = (ANCHO - sep * (columnas - 1)) / columnas;
      const altoMax = 190;
      for (let i = 0; i < fotos.length; i += columnas) {
        const fila = fotos.slice(i, i + columnas);
        const imagenes = [];
        for (const f of fila) {
          imagenes.push({ img: await doc.embedJpg(f.bytes), foto: f });
          d.alAvanzar?.(++fotosHechas, totalFotos);
        }
        const medidas = imagenes.map(({ img }) => img.scale(Math.min(anchoCelda / img.width, altoMax / img.height)));
        const altoFila = Math.max(...medidas.map((m) => m.height));
        hoja.asegurar(altoFila + 14);
        imagenes.forEach(({ img, foto }, j) => {
          const x = MARGEN + j * (anchoCelda + sep);
          const { width, height } = medidas[j];
          hoja.pagina.drawImage(img, { x, y: hoja.y - height, width, height });
          hoja.pagina.drawText(textoPdf(`Foto ${i + j + 1} · ${fechaHora(foto.tomadaEn)}`), {
            x,
            y: hoja.y - altoFila - 9,
            size: 7,
            font: hoja.normal,
            color: C.secundario,
          });
        });
        hoja.y -= altoFila + 14;
      }
    }

    hoja.y -= 4;
    hoja.linea();
    hoja.y -= 10;
  }

  // Pie de página
  const paginas = doc.getPages();
  const pie = textoPdf(`${d.ruta.nombre} · ${fechaHora(d.generadoEn)}`);
  paginas.forEach((pagina, i) => {
    const texto = `${pie} · Página ${i + 1} de ${paginas.length}`;
    const recortado = partirLineas(texto, hoja.normal, 7.5, ANCHO)[0];
    const ancho = hoja.normal.widthOfTextAtSize(recortado, 7.5);
    pagina.drawText(recortado, { x: (A4[0] - ancho) / 2, y: 22, size: 7.5, font: hoja.normal, color: C.secundario });
  });

  return doc.save();
}
