import { centro, distanciaKm, type Punto } from './geo';
import { normalizarClave } from './texto';

export interface ParadaRuteable {
  id: number;
  zona: string;
  lat?: number;
  lng?: number;
}

/**
 * Orden de visita para un recorrido que empieza en `inicio` y no vuelve:
 * vecino más cercano y luego mejora 2-opt (invierte tramos mientras acorte el recorrido).
 */
export function recorridoAbierto<T extends Punto>(inicio: Punto, puntos: T[]): T[] {
  if (puntos.length <= 1) return [...puntos];

  // 1) Vecino más cercano.
  const pendientes = [...puntos];
  const ruta: T[] = [];
  let actual: Punto = inicio;
  while (pendientes.length) {
    let mejor = 0;
    let mejorD = Infinity;
    pendientes.forEach((p, i) => {
      const d = distanciaKm(actual, p);
      if (d < mejorD) {
        mejorD = d;
        mejor = i;
      }
    });
    actual = pendientes[mejor];
    ruta.push(pendientes.splice(mejor, 1)[0]);
  }

  // 2) 2-opt para recorrido abierto con inicio fijo.
  const nodos: Punto[] = [inicio, ...ruta];
  const d = (i: number, j: number) => distanciaKm(nodos[i], nodos[j]);
  let mejoro = true;
  let vueltas = 0;
  while (mejoro && vueltas++ < 50) {
    mejoro = false;
    for (let i = 1; i < nodos.length - 1; i++) {
      for (let k = i + 1; k < nodos.length; k++) {
        // Se invierte el tramo i..k. Si k es el último, no hay arista después.
        const antes = d(i - 1, i) + (k + 1 < nodos.length ? d(k, k + 1) : 0);
        const despues = d(i - 1, k) + (k + 1 < nodos.length ? d(i, k + 1) : 0);
        if (despues + 1e-9 < antes) {
          const tramo = nodos.slice(i, k + 1).reverse();
          nodos.splice(i, tramo.length, ...tramo);
          mejoro = true;
        }
      }
    }
  }
  return nodos.slice(1) as T[];
}

export function longitudKm(inicio: Punto | null, puntos: Punto[]): number {
  let total = 0;
  let previo = inicio;
  for (const p of puntos) {
    if (previo) total += distanciaKm(previo, p);
    previo = p;
  }
  return total;
}

/**
 * Calcula el orden de entrega.
 * - Con `respetarZonas`, primero decide el orden de las zonas (por su centro) y luego
 *   ordena las paradas dentro de cada zona, siguiendo desde la última parada de la zona anterior.
 * - Las paradas sin ubicación quedan al final de su zona (o al final de todo).
 */
export function ordenarEntregas<T extends ParadaRuteable>(
  inicio: Punto,
  paradas: T[],
  respetarZonas: boolean,
): T[] {
  const conPunto = (p: T): p is T & Punto => p.lat != null && p.lng != null;

  if (!respetarZonas) {
    const ubicadas = paradas.filter(conPunto);
    return [...recorridoAbierto(inicio, ubicadas), ...paradas.filter((p) => !conPunto(p))];
  }

  const zonas = new Map<string, T[]>();
  for (const p of paradas) {
    const z = normalizarClave(p.zona);
    if (!zonas.has(z)) zonas.set(z, []);
    zonas.get(z)!.push(p);
  }

  const conCentro = [...zonas.values()]
    .map((lista) => ({ lista, ubicadas: lista.filter(conPunto) }))
    .map((z) => ({ ...z, ...(z.ubicadas.length ? centro(z.ubicadas) : { lat: NaN, lng: NaN }) }));
  const ordenZonas = [
    ...recorridoAbierto(inicio, conCentro.filter((z) => !Number.isNaN(z.lat))),
    ...conCentro.filter((z) => Number.isNaN(z.lat)),
  ];

  const resultado: T[] = [];
  let actual: Punto = inicio;
  for (const z of ordenZonas) {
    const orden = recorridoAbierto(actual, z.ubicadas);
    resultado.push(...orden, ...z.lista.filter((p) => !conPunto(p)));
    if (orden.length) actual = orden[orden.length - 1];
  }
  return resultado;
}
