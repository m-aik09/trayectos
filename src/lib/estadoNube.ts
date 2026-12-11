/**
 * Sincronización automática y su estado para la interfaz.
 * Se sincroniza al abrir la app, al volver internet o al volver a la app, unos segundos después
 * de cada cambio y cada 2 minutos mientras la app está a la vista.
 */
import { liveQuery } from 'dexie';
import { useSyncExternalStore } from 'react';
import type { Session } from '@supabase/supabase-js';
import { db } from '../db';
import { cerrarSesion, iniciarSesion, mensajeErrorNube, nubeConfigurada, obtenerCliente, remotoSupabase } from './nube';
import { cambiosPendientes, sincronizar, type Cursores } from './sincronizar';

export type FaseNube =
  | 'sin_configurar'
  | 'cargando'
  | 'sin_sesion'
  | 'sincronizando'
  | 'al_dia'
  | 'pendiente'
  | 'error'
  | 'otra_cuenta';

export interface EstadoNube {
  fase: FaseNube;
  correo?: string;
  ultima?: number;
  pendientes: number;
  error?: string;
}

const CLAVE_USUARIO = 'trayectos-nube-usuario';
const CLAVE_ULTIMA = 'trayectos-nube-ultima';
const claveCursor = (usuario: string, tabla: string) => `trayectos-nube-cursor:${usuario}:${tabla}`;

let estado: EstadoNube = { fase: nubeConfigurada() ? 'cargando' : 'sin_configurar', pendientes: 0 };
const oyentes = new Set<() => void>();

function cambiar(parcial: Partial<EstadoNube>) {
  estado = { ...estado, ...parcial };
  oyentes.forEach((f) => f());
}

export function usarEstadoNube(): EstadoNube {
  return useSyncExternalStore(
    (f) => {
      oyentes.add(f);
      return () => oyentes.delete(f);
    },
    () => estado,
  );
}

let usuarioId: string | null = null;
let sesionPendiente: Session | null = null;
let enCurso: Promise<void> | null = null;
let repetir = false;
let temporizador: ReturnType<typeof setTimeout> | undefined;

function cursores(usuario: string): Cursores {
  return {
    leer: (t) => localStorage.getItem(claveCursor(usuario, t)),
    guardar: (t, v) => localStorage.setItem(claveCursor(usuario, t), v),
  };
}

function programar(espera: number) {
  if (!usuarioId) return;
  clearTimeout(temporizador);
  temporizador = setTimeout(() => void sincronizarAhora(), espera);
}

export function sincronizarAhora(): Promise<void> {
  if (!usuarioId) return Promise.resolve();
  if (enCurso) {
    repetir = true;
    return enCurso;
  }
  enCurso = (async () => {
    let error: string | undefined;
    do {
      repetir = false;
      cambiar({ fase: 'sincronizando', error: undefined });
      try {
        await sincronizar(remotoSupabase(await obtenerCliente()), cursores(usuarioId!));
        const ultima = Date.now();
        localStorage.setItem(CLAVE_ULTIMA, String(ultima));
        cambiar({ ultima });
      } catch (e) {
        error = mensajeErrorNube(e);
        repetir = false;
      }
    } while (repetir && usuarioId);
    const pendientes = await cambiosPendientes();
    if (error) cambiar({ fase: 'error', error, pendientes });
    else cambiar({ fase: pendientes ? 'pendiente' : 'al_dia', pendientes });
    enCurso = null;
  })();
  return enCurso;
}

function aplicarSesion(sesion: Session | null) {
  if (!sesion) {
    usuarioId = null;
    cambiar({ fase: 'sin_sesion', correo: undefined, error: undefined });
    return;
  }
  const previo = localStorage.getItem(CLAVE_USUARIO);
  if (previo && previo !== sesion.user.id) {
    // Este dispositivo tiene datos de otra cuenta: no se mezclan.
    usuarioId = null;
    sesionPendiente = sesion;
    cambiar({ fase: 'otra_cuenta', correo: sesion.user.email });
    return;
  }
  localStorage.setItem(CLAVE_USUARIO, sesion.user.id);
  const nuevo = usuarioId !== sesion.user.id;
  usuarioId = sesion.user.id;
  const ultima = Number(localStorage.getItem(CLAVE_ULTIMA)) || undefined;
  cambiar({ correo: sesion.user.email, ultima, ...(nuevo ? { fase: 'pendiente' as const } : {}) });
  if (nuevo) programar(0);
}

let iniciada = false;

/** Arranca la sincronización automática (si está configurada). Se llama una vez al abrir la app. */
export async function iniciarNube() {
  if (iniciada || !nubeConfigurada()) return;
  iniciada = true;

  liveQuery(cambiosPendientes).subscribe((pendientes) => {
    const fase = estado.fase === 'al_dia' && pendientes ? 'pendiente' : estado.fase;
    cambiar({ pendientes, fase });
    if (pendientes) programar(4000);
  });
  window.addEventListener('online', () => programar(1000));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') programar(500);
  });
  setInterval(() => {
    if (document.visibilityState === 'visible') programar(0);
  }, 120_000);

  try {
    const sb = await obtenerCliente();
    // No se llama a Supabase dentro de este aviso (puede trabarse): solo se programa.
    sb.auth.onAuthStateChange((_evento, sesion) => aplicarSesion(sesion));
  } catch (e) {
    cambiar({ fase: 'error', error: mensajeErrorNube(e) });
  }
}

export async function entrar(correo: string, contrasena: string) {
  await iniciarSesion(correo, contrasena);
}

export async function salir() {
  clearTimeout(temporizador);
  await cerrarSesion();
}

/**
 * Para entrar con otra cuenta en un dispositivo que tiene datos de la anterior: borra los datos
 * de este dispositivo (rutas, paradas, fotos y ubicaciones) y baja los de la cuenta nueva.
 */
export async function borrarDatosLocalesYUsarCuenta() {
  if (!sesionPendiente) return;
  await db.transaction('rw', [db.rutas, db.paradas, db.evidencias, db.ubicaciones, db.lugares, db.borrados], async () => {
    await Promise.all([
      db.rutas.clear(),
      db.paradas.clear(),
      db.evidencias.clear(),
      db.ubicaciones.clear(),
      db.lugares.clear(),
      db.borrados.clear(),
    ]);
  });
  for (const k of Object.keys(localStorage)) if (k.startsWith('trayectos-nube-cursor:')) localStorage.removeItem(k);
  localStorage.removeItem(CLAVE_USUARIO);
  localStorage.removeItem(CLAVE_ULTIMA);
  const sesion = sesionPendiente;
  sesionPendiente = null;
  aplicarSesion(sesion);
}
