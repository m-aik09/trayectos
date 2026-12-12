import { tituloPropio } from './texto';

/** Mensaje que se envía al cliente para confirmar la dirección. Se puede cambiar en Ajustes. */
export const MENSAJE_PREDETERMINADO =
  'Hola {nombre}, buen día. Te hablamos de Virgin Mobile, te contamos que el día de hoy te entregaremos tu SIM, ' +
  'esta es la dirección que tenemos: {direccion}. ' +
  '¿Me confirma si la dirección está correcta?, si no es así, por favor indíqueme la dirección correcta. ' +
  'Si puede, envíeme su ubicación y alguna indicación en especial ' +
  'por WhatsApp para llegar sin problema y puedas disfrutar mucho más rápido de nuestros servicios. ¡Gracias!';

export const MARCADORES = ['{nombre}', '{sobres}', '{direccion}'] as const;

const CLAVE_ALMACEN = 'trayectos-mensaje-whatsapp';

export function leerPlantilla(): string {
  try {
    return localStorage.getItem(CLAVE_ALMACEN) || MENSAJE_PREDETERMINADO;
  } catch {
    return MENSAJE_PREDETERMINADO;
  }
}

/** Guarda el mensaje propio; vacío o null vuelve al predeterminado. */
export function guardarPlantilla(texto: string | null) {
  const t = texto?.trim();
  if (t && t !== MENSAJE_PREDETERMINADO) localStorage.setItem(CLAVE_ALMACEN, t);
  else localStorage.removeItem(CLAVE_ALMACEN);
}

interface DatosMensaje {
  nombre: string;
  sobres: number;
  direccion: string;
  ciudad: string;
}

/** Reemplaza {nombre}, {sobres} y {direccion} con los datos del cliente. */
export function armarMensaje(plantilla: string, p: DatosMensaje): string {
  const direccion = [p.direccion.trim(), tituloPropio(p.ciudad.trim())].filter(Boolean).join(', ');
  return plantilla
    .replaceAll('{nombre}', tituloPropio(p.nombre.trim()))
    .replaceAll('{sobres}', `${p.sobres} ${p.sobres === 1 ? 'sobre' : 'sobres'}`)
    .replaceAll('{direccion}', direccion || '(sin dirección)')
    .replace(/[ \t]+([,.!?])/g, '$1') // "Hola , buen día" cuando no hay nombre
    .trim();
}
