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

// Número colombiano completo: celular (3XX XXX XXXX) o fijo con indicativo (60X XXX XXXX), con o sin 57.
const COMPLETO = /^(?:57)?(?:3\d{9}|60\d{8})$/;
// Fijo local de 7 dígitos (sin indicativo). Lo que empieza por 3, 57 o 60 puede seguir siendo
// un celular o un número con indicativo, así que no se cierra todavía.
const FIJO_LOCAL = /^(?!60|57)[24-8]\d{6}$/;
// Comienzos que todavía pueden completarse con el siguiente grupo de dígitos.
const INCOMPLETO = /^(?:3\d{0,8}|60\d{0,7}|57|573\d{0,8}|576|5760\d{0,7}|[2-8]\d{0,5})$/;

/**
 * Una celda puede traer varios teléfonos: "300 123 4567 / 310 765 4321", "3001234567 3107654321",
 * "300-123-4567-310-765-4321". Se juntan los grupos de dígitos hasta formar un número completo, así
 * que dos números seguidos no se pegan en uno inválido. Una cédula (10 dígitos que empiezan por 1)
 * y los restos sueltos (".0", trozos cortos) se descartan.
 */
export function separarTelefonos(valor: unknown): string[] {
  const grupos = String(valor ?? '').match(/\d+/g) ?? [];
  const resultado: string[] = [];
  const agregar = (d: string) => {
    let n: string | null = null;
    if (COMPLETO.test(d)) n = d.length === 12 ? `+${d}` : `+57${d}`;
    // Formato desconocido (fijo local, número cortado…): se deja tal cual para poder corregirlo.
    else if (d.length >= 7 && d.length <= 13 && !/^1\d{9}$/.test(d)) n = d;
    if (n && !resultado.includes(n)) resultado.push(n);
  };
  let acumulado = '';
  for (const g of grupos) {
    const junto = acumulado + g;
    if (COMPLETO.test(junto) || FIJO_LOCAL.test(junto)) {
      agregar(junto);
      acumulado = '';
    } else if (INCOMPLETO.test(junto)) {
      acumulado = junto;
    } else {
      // No encaja: lo acumulado es un número aparte y se empieza de nuevo con este grupo.
      if (acumulado) agregar(acumulado);
      if (COMPLETO.test(g) || !INCOMPLETO.test(g)) {
        agregar(g);
        acumulado = '';
      } else {
        acumulado = g;
      }
    }
  }
  if (acumulado) agregar(acumulado);
  return resultado;
}

/** true si el valor trae al menos un número colombiano completo (celular o fijo con indicativo). */
export function tieneTelefonoValido(valor: unknown): boolean {
  return separarTelefonos(valor).some((t) => COMPLETO.test(t.replace(/\D/g, '')));
}

/**
 * La IA (y a veces el archivo) confunde la columna de teléfono con la de cédula.
 * Si el teléfono no trae ningún número válido y la cédula sí, se intercambian.
 * Si la cédula es el mismo número que el teléfono, se deja vacía.
 */
export function repararTelefonoYDocumento(telefono: string, documento: string): { telefono: string; documento: string } {
  if (!documento) return { telefono, documento };
  if (!tieneTelefonoValido(telefono) && tieneTelefonoValido(documento)) return { telefono: documento, documento: telefono };
  const tels = separarTelefonos(telefono);
  const doc = separarTelefonos(documento);
  if (doc.length && doc.every((d) => tels.includes(d))) return { telefono, documento: '' };
  return { telefono, documento };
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
