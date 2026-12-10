/** Lectura de PDF en el navegador con pdf.js (sin enviar nada a internet). */
import * as pdfjs from 'pdfjs-dist';
import urlTrabajador from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { reconstruirFilas, type TrozoTexto } from './pdfTabla';

pdfjs.GlobalWorkerOptions.workerSrc = urlTrabajador;

export interface PdfLeido {
  /** Filas reconstruidas a partir del texto (vacío si el PDF es escaneado). */
  filas: unknown[][];
  /** true si el PDF casi no tiene texto: es una imagen escaneada y hay que leerlo con IA. */
  escaneado: boolean;
  paginas: number;
}

type DocumentoPdf = Awaited<ReturnType<typeof pdfjs.getDocument>['promise']>;

/** Abre el PDF, ejecuta `usar` y libera la memoria al terminar. */
async function conPdf<T>(datos: ArrayBuffer, usar: (doc: DocumentoPdf) => Promise<T>): Promise<T> {
  // Se pasa una copia: pdf.js se queda con el búfer que recibe y lo deja inutilizable.
  const tarea = pdfjs.getDocument({ data: new Uint8Array(datos.slice(0)) });
  try {
    return await usar(await tarea.promise);
  } finally {
    await tarea.destroy();
  }
}

export function leerPdf(datos: ArrayBuffer): Promise<PdfLeido> {
  return conPdf(datos, async (doc) => {
    const trozos: TrozoTexto[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const pagina = await doc.getPage(n);
      const contenido = await pagina.getTextContent();
      for (const item of contenido.items) {
        if (!('str' in item) || !item.str.trim()) continue;
        const [, , , escalaY, x, y] = item.transform as number[];
        trozos.push({
          texto: item.str,
          x,
          y,
          ancho: item.width,
          alto: item.height || Math.abs(escalaY) || 10,
          pagina: n,
        });
      }
    }
    const caracteres = trozos.reduce((s, t) => s + t.texto.length, 0);
    const escaneado = caracteres < 40 * doc.numPages;
    return { filas: escaneado ? [] : reconstruirFilas(trozos), escaneado, paginas: doc.numPages };
  });
}

/** Convierte cada página en una imagen JPEG (para leer PDFs escaneados con IA). */
export function paginasComoImagenes(datos: ArrayBuffer, anchoObjetivo = 2000): Promise<Blob[]> {
  return conPdf(datos, async (doc) => {
    const imagenes: Blob[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const pagina = await doc.getPage(n);
      const base = pagina.getViewport({ scale: 1 });
      const viewport = pagina.getViewport({ scale: anchoObjetivo / base.width });
      const lienzo = document.createElement('canvas');
      lienzo.width = Math.round(viewport.width);
      lienzo.height = Math.round(viewport.height);
      const ctx = lienzo.getContext('2d')!;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, lienzo.width, lienzo.height);
      await pagina.render({ canvas: lienzo, canvasContext: ctx, viewport }).promise;
      imagenes.push(
        await new Promise<Blob>((ok, mal) =>
          lienzo.toBlob((b) => (b ? ok(b) : mal(new Error('No se pudo convertir la página'))), 'image/jpeg', 0.85),
        ),
      );
    }
    return imagenes;
  });
}
