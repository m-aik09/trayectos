import * as XLSX from 'xlsx';

export interface HojaLeida {
  nombre: string;
  /** Celdas de cada fila (incluye filas vacías para no perder la numeración). */
  filas: unknown[][];
  /** Número de fila en Excel de cada elemento de `filas` (1 = primera fila). */
  numerosFila: number[];
  /** true si la fila está oculta en el archivo (por ejemplo, por un filtro). */
  ocultas: boolean[];
  /** Letra de cada columna en Excel: "A", "B", ... */
  letras: string[];
}

export function leerLibro(datos: ArrayBuffer | string): HojaLeida[] {
  const libro =
    typeof datos === 'string'
      ? XLSX.read(datos, { type: 'string', raw: false })
      : XLSX.read(datos, { type: 'array', cellStyles: true });

  return libro.SheetNames.map((nombre) => {
    const hoja = libro.Sheets[nombre];
    const rango = hoja['!ref'] ? XLSX.utils.decode_range(hoja['!ref']) : null;
    const filas = XLSX.utils.sheet_to_json<unknown[]>(hoja, { header: 1, defval: '', blankrows: true, raw: true });
    const inicioFila = rango?.s.r ?? 0;
    const inicioCol = rango?.s.c ?? 0;
    const ancho = filas.reduce((max, f) => Math.max(max, f.length), 0);
    const propsFilas = hoja['!rows'] ?? [];
    return {
      nombre,
      filas,
      numerosFila: filas.map((_, i) => inicioFila + i + 1),
      ocultas: filas.map((_, i) => Boolean(propsFilas[inicioFila + i]?.hidden)),
      letras: Array.from({ length: ancho }, (_, i) => XLSX.utils.encode_col(inicioCol + i)),
    };
  });
}

/** Hoja a partir de filas ya armadas (PDF o lectura con IA). */
export function hojaDesdeFilas(nombre: string, filas: unknown[][]): HojaLeida {
  const ancho = filas.reduce((max, f) => Math.max(max, f.length), 0);
  return {
    nombre,
    filas,
    numerosFila: filas.map((_, i) => i + 1),
    ocultas: filas.map(() => false),
    letras: Array.from({ length: ancho }, (_, i) => XLSX.utils.encode_col(i)),
  };
}

export type Lectura =
  | { tipo: 'tabla'; hojas: HojaLeida[]; origen: 'excel' | 'pdf' }
  | { tipo: 'imagenes'; imagenes: Blob[]; origen: 'foto' | 'pdf-escaneado' };

const esImagen = (f: File) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name);
const esPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);

/**
 * Lee lo que eligió el usuario:
 *  - Excel/CSV o PDF con texto: se lee aquí mismo, sin internet.
 *  - Fotos o PDF escaneado: se devuelven las imágenes para leerlas con IA.
 */
export async function leerArchivos(archivos: File[]): Promise<Lectura> {
  if (!archivos.length) throw new Error('No se eligió ningún archivo');
  if (archivos.every(esImagen)) return { tipo: 'imagenes', imagenes: archivos, origen: 'foto' };
  if (archivos.length > 1) throw new Error('Elige un solo Excel o PDF, o varias fotos');
  const [a] = archivos;
  if (esPdf(a)) {
    const { leerPdf, paginasComoImagenes } = await import('./pdf');
    const datos = await a.arrayBuffer();
    const pdf = await leerPdf(datos);
    if (!pdf.escaneado) return { tipo: 'tabla', hojas: [hojaDesdeFilas('PDF', pdf.filas)], origen: 'pdf' };
    return { tipo: 'imagenes', imagenes: await paginasComoImagenes(datos), origen: 'pdf-escaneado' };
  }
  return { tipo: 'tabla', hojas: await leerArchivo(a), origen: 'excel' };
}

/** Lee un archivo elegido por el usuario (Excel o CSV). */
export async function leerArchivo(archivo: File): Promise<HojaLeida[]> {
  if (/\.(csv|txt)$/i.test(archivo.name)) {
    // Se decodifica como UTF-8 para conservar tildes y la ñ.
    const texto = new TextDecoder('utf-8').decode(await archivo.arrayBuffer());
    return leerLibro(texto);
  }
  return leerLibro(await archivo.arrayBuffer());
}
