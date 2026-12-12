/**
 * Convierte un teléfono tal como viene en el archivo a formato internacional
 * para el enlace tel:. Devuelve null si no hay dígitos.
 *  573009998877 -> +573009998877
 *  3109998877   -> +573109998877
 *  6044445566   -> +576044445566 (fijo con indicativo nuevo)
 */
export function normalizarTelefono(valor: unknown): string | null {
  const d = String(valor ?? '').replace(/\D/g, '');
  if (!d) return null;
  if (d.length === 12 && d.startsWith('57')) return `+${d}`;
  if (d.length === 10 && (d.startsWith('3') || d.startsWith('60'))) return `+57${d}`;
  return d; // formato desconocido: se marca tal cual
}

/** Una celda puede traer varios teléfonos: "300 123 4567 / 310 765 4321". */
export function separarTelefonos(valor: unknown): string[] {
  const texto = String(valor ?? '');
  const trozos = texto.split(/[\/;,|]|\s+y\s+|\s+o\s+/i);
  const resultado: string[] = [];
  for (const t of trozos) {
    const n = normalizarTelefono(t);
    if (n && n.replace(/\D/g, '').length >= 7 && !resultado.includes(n)) resultado.push(n);
  }
  return resultado;
}

/** +573009998877 -> "300 999 8877" */
export function formatearTelefono(tel: string): string {
  const d = tel.replace(/\D/g, '');
  const local = d.length === 12 && d.startsWith('57') ? d.slice(2) : d;
  if (local.length === 10) return `${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6)}`;
  return tel;
}

export function enlaceTelefono(tel: string): string {
  return `tel:${tel}`;
}

/** Celular colombiano (+57 3XX…): los fijos no tienen WhatsApp. */
export function esCelular(tel: string): boolean {
  const d = tel.replace(/\D/g, '');
  return d.length === 12 && d.startsWith('573');
}

/** Abre WhatsApp (la app en el celular, WhatsApp Web en el PC) con el mensaje ya escrito. */
export function enlaceWhatsApp(tel: string, mensaje: string): string {
  return `https://wa.me/${tel.replace(/\D/g, '')}?text=${encodeURIComponent(mensaje)}`;
}
