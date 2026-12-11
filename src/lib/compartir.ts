/** Compartir (WhatsApp, correo, Drive…) o descargar archivos generados en el teléfono. */

export function puedeCompartirArchivo(nombre: string, tipo: string): boolean {
  try {
    return !!navigator.canShare?.({ files: [new File([''], nombre, { type: tipo })] });
  } catch {
    return false;
  }
}

export function puedeCompartirTexto(): boolean {
  return typeof navigator.share === 'function';
}

export function descargar(datos: Blob, nombre: string) {
  const url = URL.createObjectURL(datos);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

const cancelado = (e: unknown) => e instanceof DOMException && e.name === 'AbortError';

/**
 * Abre el menú de compartir del teléfono. Si no se puede compartir el archivo, lo descarga.
 * Devuelve false si la persona cerró el menú sin elegir nada.
 */
export async function compartirArchivo(datos: Blob, nombre: string, titulo: string): Promise<boolean> {
  const archivo = new File([datos], nombre, { type: datos.type });
  if (navigator.canShare?.({ files: [archivo] })) {
    try {
      await navigator.share({ files: [archivo], title: titulo });
      return true;
    } catch (e) {
      if (cancelado(e)) return false;
      // Otro error (p. ej. se venció el permiso del toque): se descarga.
    }
  }
  descargar(datos, nombre);
  return true;
}

export async function compartirTexto(texto: string, titulo: string): Promise<boolean> {
  try {
    await navigator.share({ text: texto, title: titulo });
    return true;
  } catch (e) {
    if (cancelado(e)) return false;
    throw e;
  }
}

export function tamanoLegible(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}
