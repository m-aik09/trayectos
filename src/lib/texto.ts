/** Minúsculas, sin tildes y con espacios simples. */
export function normalizar(s: unknown): string {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Como normalizar, pero además quita la puntuación: sirve para comparar nombres o encabezados. */
export function normalizarClave(s: unknown): string {
  return normalizar(s)
    .replace(/[^a-z0-9#ñ ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** "SAN ANTONIO DE PRADO" -> "San Antonio de Prado" */
export function tituloPropio(s: string): string {
  const menores = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'el']);
  return s
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((p, i) => (i > 0 && menores.has(p) ? p : p.charAt(0).toUpperCase() + p.slice(1)))
    .join(' ');
}
