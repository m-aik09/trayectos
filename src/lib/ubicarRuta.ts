import { claveUbicacion, db, guardarUbicacion, type Parada } from '../db';
import { extraerNucleo } from './direccion';
import { direccionAUbicar } from './direccionConfirmada';
import { buscarCajaLugar, esAutomatica, ubicarDireccion, type Precision } from './geocodificar';
import type { Caja, Punto } from './geo';
import { normalizarClave } from './texto';

export interface ProgresoUbicacion {
  hechas: number;
  total: number;
  actual?: string;
  /** Cuántas se resolvieron con la memoria, sin consultar internet. */
  desdeMemoria: number;
}

async function cajaDe(zona: string, ciudad: string, senal: AbortSignal): Promise<Caja | null> {
  const clave = `${normalizarClave(zona)}|${normalizarClave(ciudad)}`;
  const guardado = await db.lugares.get(clave);
  if (guardado) return guardado.caja;
  const caja = await buscarCajaLugar(zona, ciudad, senal);
  await db.lugares.put({ clave, caja, actualizadoEn: Date.now() });
  return caja;
}

/**
 * Hasta esta fecha la búsqueda confundía "Calle 10" con "Calle 10 Sur" y no comprobaba la placa: lo que
 * encontró sola antes se busca otra vez. Lo guardado por una persona (GPS, a mano) se respeta siempre.
 */
const BUSQUEDA_CORREGIDA = Date.UTC(2026, 11, 16);

/**
 * Ubica en el mapa las paradas que aún no tienen coordenadas.
 * Primero mira la memoria (direcciones ya encontradas en rutas anteriores) y luego OpenStreetMap.
 * Con `rebuscar` también vuelve a buscar las que la app ubicó sola (nunca las corregidas, de GPS o del cliente).
 */
export async function ubicarParadas(
  paradas: Parada[],
  alProgresar: (p: ProgresoUbicacion) => void,
  senal: AbortSignal,
  rebuscar = false,
): Promise<void> {
  const sinUbicar = paradas.filter((p) => (p.lat == null || (rebuscar && esAutomatica(p.precision))) && direccionAUbicar(p));
  // Una consulta por dirección distinta (el mismo edificio puede tener varios clientes).
  const porClave = new Map<string, Parada[]>();
  for (const p of sinUbicar) {
    const k = claveUbicacion(p);
    if (!porClave.has(k)) porClave.set(k, []);
    porClave.get(k)!.push(p);
  }

  const progreso: ProgresoUbicacion = { hechas: 0, total: porClave.size, desdeMemoria: 0 };
  alProgresar({ ...progreso });

  for (const [clave, grupo] of porClave) {
    if (senal.aborted) throw new DOMException('Cancelado', 'AbortError');
    const p = grupo[0];
    const direccion = direccionAUbicar(p);
    progreso.actual = p.nombre || direccion;
    alProgresar({ ...progreso });

    const guardada = await db.ubicaciones.get(clave);
    const vencida = guardada && esAutomatica(guardada.precision) && (rebuscar || guardada.actualizadaEn < BUSQUEDA_CORREGIDA);
    const memoria = vencida ? undefined : guardada;
    let punto: Punto | undefined;
    let precision: Precision;
    if (memoria) {
      punto = { lat: memoria.lat, lng: memoria.lng };
      precision = memoria.precision;
      progreso.desdeMemoria++;
    } else {
      const caja = await cajaDe(p.zona, p.ciudad, senal);
      const r = await ubicarDireccion(direccion, p.ciudad, extraerNucleo(direccion), caja, senal);
      punto = r.punto;
      precision = r.precision;
    }

    // Al buscar de nuevo, el centro del barrio no reemplaza un punto que ya estaba (puede ser falla de la red).
    const empeora = p.lat != null && (precision === 'zona' || precision === 'no_encontrada');
    if (empeora) {
      /* se deja como estaba */
    } else if (punto) {
      await guardarUbicacion(p, punto, precision);
    } else {
      await db.paradas.bulkUpdate(grupo.map((g) => ({ key: g.id, changes: { precision } })));
    }
    progreso.hechas++;
    alProgresar({ ...progreso });
  }
}
