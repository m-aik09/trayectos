/**
 * Conexión con Supabase (plan gratuito). La URL y la clave pública del proyecto llegan en la
 * compilación (variables VITE_SUPABASE_*); sin ellas la app funciona igual, sin sincronizar.
 * La clave pública puede ir en la app: la seguridad la dan las reglas RLS de supabase/trayectos.sql.
 */
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import type { FilaNube, Remoto, TablaNube } from './sincronizar';

const URL_PROYECTO = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const CLAVE_PUBLICA = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

export const nubeConfigurada = () => !!(URL_PROYECTO && CLAVE_PUBLICA);

let cliente: Promise<SupabaseClient> | null = null;

/** El cliente de Supabase se carga solo si la sincronización está configurada. */
export function obtenerCliente(): Promise<SupabaseClient> {
  if (!nubeConfigurada()) return Promise.reject(new Error('La sincronización no está configurada.'));
  cliente ??= import('@supabase/supabase-js').then(({ createClient }) =>
    createClient(URL_PROYECTO!, CLAVE_PUBLICA!, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        // La app usa # para sus pantallas; no hay enlaces de inicio de sesión que leer.
        detectSessionInUrl: false,
        storageKey: 'trayectos-sesion',
      },
    }),
  );
  return cliente;
}

export function mensajeErrorNube(e: unknown): string {
  const texto = e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String(e.message) : String(e);
  if (/invalid login credentials/i.test(texto)) return 'Correo o contraseña incorrectos.';
  if (/email not confirmed/i.test(texto)) return 'El correo de esta cuenta no está confirmado.';
  if (/failed to fetch|network|load failed/i.test(texto)) return 'Sin conexión con la nube. Se sincronizará cuando haya internet.';
  if (/jwt|token/i.test(texto) && /expired|invalid/i.test(texto)) return 'La sesión venció. Vuelve a entrar.';
  if (/relation .* does not exist|could not find the table/i.test(texto)) {
    return 'Faltan las tablas en Supabase: ejecuta supabase/trayectos.sql en el SQL Editor.';
  }
  return texto;
}

export async function iniciarSesion(correo: string, contrasena: string): Promise<Session> {
  const sb = await obtenerCliente();
  const { data, error } = await sb.auth.signInWithPassword({ email: correo.trim(), password: contrasena });
  if (error) throw new Error(mensajeErrorNube(error));
  return data.session;
}

export async function cerrarSesion() {
  const sb = await obtenerCliente();
  await sb.auth.signOut({ scope: 'local' });
}

export async function sesionActual(): Promise<Session | null> {
  const sb = await obtenerCliente();
  const { data } = await sb.auth.getSession();
  return data.session;
}

const LOTE_IN = 100;

export function remotoSupabase(sb: SupabaseClient): Remoto {
  const revisar = (error: unknown) => {
    if (error) throw new Error(mensajeErrorNube(error));
  };
  return {
    async subir(tabla: TablaNube, filas: FilaNube[]) {
      if (!filas.length) return;
      // defaultToNull: false → las columnas que no se envían (user_id) toman su valor por defecto.
      const { error } = await sb
        .from(tabla)
        .upsert(filas, { onConflict: tabla === 'ubicaciones' ? 'user_id,clave' : 'uid', defaultToNull: false });
      revisar(error);
    },
    async borrarRutas(uids: string[], momento: string) {
      const cambios = { borrado_en: momento, modificado_en: momento };
      for (let i = 0; i < uids.length; i += LOTE_IN) {
        const lote = uids.slice(i, i + LOTE_IN);
        revisar((await sb.from('rutas').update(cambios).in('uid', lote)).error);
        revisar((await sb.from('paradas').update(cambios).in('ruta_uid', lote)).error);
      }
    },
    async bajar(tabla: TablaNube, desde: string | null, desplazamiento: number, limite: number) {
      let consulta = sb
        .from(tabla)
        .select('*')
        .order('actualizado_en')
        .order(tabla === 'ubicaciones' ? 'clave' : 'uid')
        .range(desplazamiento, desplazamiento + limite - 1);
      if (desde) consulta = consulta.gt('actualizado_en', desde);
      const { data, error } = await consulta;
      revisar(error);
      return (data ?? []) as unknown as FilaNube[];
    },
  };
}
