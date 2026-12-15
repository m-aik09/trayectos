import { distanciaKm, type Punto } from './geo';
import { normalizarClave } from './texto';

export interface ParadaRuteable {
  id: number;
  zona: string;
  lat?: number;
  lng?: number;
}

const EPS = 1e-9;

/** Matriz de distancias: el nodo 0 es el punto de partida y los demás son los puntos en orden. */
function matriz(inicio: Punto, puntos: Punto[]): number[][] {
  const nodos = [inicio, ...puntos];
  return nodos.map((a) => nodos.map((b) => distanciaKm(a, b)));
}

/** Largo de un recorrido abierto que sale del nodo 0 (no vuelve). */
function largo(D: number[][], s: number[]): number {
  let total = 0;
  let previo = 0;
  for (const n of s) {
    total += D[previo][n];
    previo = n;
  }
  return total;
}

/** ¿Cada grupo aparece en un solo tramo seguido? (sin grupos, siempre sí). */
function gruposSeguidos(s: number[], grupo: string[] | null): boolean {
  if (!grupo) return true;
  const vistos = new Set<string>();
  for (let i = 0; i < s.length; i++) {
    const g = grupo[s[i]];
    if (i > 0 && g === grupo[s[i - 1]]) continue;
    if (vistos.has(g)) return false;
    vistos.add(g);
  }
  return true;
}

/** Recorrido por vecino más cercano desde `desde`, sobre los nodos `pendientes`. */
function vecinoMasCercano(D: number[][], desde: number, pendientes: number[]): number[] {
  const resto = [...pendientes];
  const ruta: number[] = [];
  let actual = desde;
  while (resto.length) {
    let mejor = 0;
    for (let i = 1; i < resto.length; i++) if (D[actual][resto[i]] < D[actual][resto[mejor]]) mejor = i;
    actual = resto.splice(mejor, 1)[0];
    ruta.push(actual);
  }
  return ruta;
}

/**
 * Mejora un recorrido abierto (inicio fijo, final libre) mientras se pueda acortar:
 * - 2-opt: invierte un tramo (quita los "cruces" y las devueltas).
 * - Or-opt: saca 1 a 3 paradas seguidas y las mete en el mejor sitio (también al revés).
 * - Con grupos (zonas): nunca parte una zona, y además prueba cambiar el orden de las zonas.
 * Todo se mide sobre el recorrido completo, así la última parada de una zona queda cerca
 * de la primera de la siguiente.
 */
function mejorar(D: number[][], inicial: number[], grupo: string[] | null): number[] {
  let s = [...inicial];
  const n = s.length;
  if (n < 2) return s;

  let mejoro = true;
  let vueltas = 0;
  while (mejoro && vueltas++ < 200) {
    mejoro = false;

    // 2-opt: invertir s[i..k].
    for (let i = 0; i < n - 1; i++) {
      for (let k = i + 1; k < n; k++) {
        if (grupo && grupo[s[i]] !== grupo[s[k]]) continue;
        const a = i === 0 ? 0 : s[i - 1];
        const d = k + 1 < n ? s[k + 1] : -1;
        const antes = D[a][s[i]] + (d >= 0 ? D[s[k]][d] : 0);
        const despues = D[a][s[k]] + (d >= 0 ? D[s[i]][d] : 0);
        if (despues + EPS < antes) {
          s = [...s.slice(0, i), ...s.slice(i, k + 1).reverse(), ...s.slice(k + 1)];
          mejoro = true;
        }
      }
    }

    // Or-opt: mover un tramo corto a otro sitio.
    for (let len = 1; len <= 3 && len < n; len++) {
      for (let i = 0; i + len <= n; i++) {
        const tramo = s.slice(i, i + len);
        if (grupo && tramo.some((x) => grupo[x] !== grupo[tramo[0]])) continue;
        const p = i === 0 ? 0 : s[i - 1];
        const q = i + len < n ? s[i + len] : -1;
        const ahorro = D[p][tramo[0]] + (q >= 0 ? D[tramo[len - 1]][q] - D[p][q] : 0);
        const resto = [...s.slice(0, i), ...s.slice(i + len)];
        let mejorCambio = -EPS;
        let mejor: number[] | null = null;
        for (let j = 0; j <= resto.length; j++) {
          const prev = j === 0 ? 0 : resto[j - 1];
          const next = j < resto.length ? resto[j] : -1;
          for (const t of len > 1 ? [tramo, [...tramo].reverse()] : [tramo]) {
            if (j === i && t === tramo) continue; // es el mismo recorrido
            const costo = D[prev][t[0]] + (next >= 0 ? D[t[len - 1]][next] - D[prev][next] : 0);
            const cambio = costo - ahorro;
            if (cambio < mejorCambio) {
              const candidato = [...resto.slice(0, j), ...t, ...resto.slice(j)];
              if (gruposSeguidos(candidato, grupo)) {
                mejorCambio = cambio;
                mejor = candidato;
              }
            }
          }
        }
        if (mejor) {
          s = mejor;
          mejoro = true;
        }
      }
    }

    // Con zonas: mover una zona completa a otra posición (tal cual o recorrida al revés).
    if (grupo) {
      const bloques: number[][] = [];
      for (const x of s) {
        const ultimo = bloques[bloques.length - 1];
        if (ultimo && grupo[ultimo[0]] === grupo[x]) ultimo.push(x);
        else bloques.push([x]);
      }
      let actual = largo(D, s);
      for (let b = 0; b < bloques.length; b++) {
        const otros = bloques.filter((_, i) => i !== b);
        for (let j = 0; j <= otros.length; j++) {
          for (const bloque of [bloques[b], [...bloques[b]].reverse()]) {
            const candidato = [...otros.slice(0, j), bloque, ...otros.slice(j)].flat();
            const l = largo(D, candidato);
            if (l + EPS < actual) {
              s = candidato;
              actual = l;
              mejoro = true;
            }
          }
        }
      }
    }
  }
  return s;
}

/**
 * Orden de visita para un recorrido que empieza en `inicio` y no vuelve:
 * vecino más cercano y luego mejoras (2-opt y Or-opt) mientras acorten el recorrido.
 */
export function recorridoAbierto<T extends Punto>(inicio: Punto, puntos: T[]): T[] {
  if (puntos.length <= 1) return [...puntos];
  const D = matriz(inicio, puntos);
  const indices = puntos.map((_, i) => i + 1);
  const orden = mejorar(D, vecinoMasCercano(D, 0, indices), null);
  return orden.map((i) => puntos[i - 1]);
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
 * - Sin zonas: el recorrido más corto que se encuentre entre todas las paradas ubicadas.
 * - Con `respetarZonas`: cada zona se termina antes de pasar a otra. Se arranca por la zona
 *   que tenga la parada más cercana y se sigue así; luego se pule el recorrido completo,
 *   incluido el orden de las zonas y por cuál parada se entra y se sale de cada una.
 * - Las paradas sin ubicación quedan al final de su zona (o al final de todo).
 */
export function ordenarEntregas<T extends ParadaRuteable>(
  inicio: Punto,
  paradas: T[],
  respetarZonas: boolean,
): T[] {
  const conPunto = (p: T): p is T & Punto => p.lat != null && p.lng != null;
  const ubicadas = paradas.filter(conPunto);
  const sinUbicar = paradas.filter((p) => !conPunto(p));

  if (!respetarZonas) return [...recorridoAbierto(inicio, ubicadas), ...sinUbicar];

  const zonaDe = (p: T) => normalizarClave(p.zona);
  const D = matriz(inicio, ubicadas);
  const grupo = ['', ...ubicadas.map(zonaDe)];

  // Arranque: desde donde voy, la zona con la parada más cercana; dentro de ella, vecino más cercano.
  const pendientes = new Set(ubicadas.map((_, i) => i + 1));
  const inicial: number[] = [];
  let actual = 0;
  while (pendientes.size) {
    let cercana = -1;
    for (const n of pendientes) if (cercana < 0 || D[actual][n] < D[actual][cercana]) cercana = n;
    const deLaZona = [...pendientes].filter((n) => grupo[n] === grupo[cercana]);
    const tramo = vecinoMasCercano(D, actual, deLaZona);
    for (const n of tramo) pendientes.delete(n);
    inicial.push(...tramo);
    actual = tramo[tramo.length - 1];
  }

  const orden = mejorar(D, inicial, grupo).map((i) => ubicadas[i - 1]);

  // Las sin ubicación van al final de su zona; las de zonas sin ninguna ubicada, al final.
  const resultado: T[] = [];
  const zonasPuestas = new Set<string>();
  for (let i = 0; i < orden.length; i++) {
    resultado.push(orden[i]);
    const z = zonaDe(orden[i]);
    const terminaZona = i === orden.length - 1 || zonaDe(orden[i + 1]) !== z;
    if (terminaZona) {
      resultado.push(...sinUbicar.filter((p) => zonaDe(p) === z));
      zonasPuestas.add(z);
    }
  }
  resultado.push(...sinUbicar.filter((p) => !zonasPuestas.has(zonaDe(p))));
  return resultado;
}

/** Cambio manual del orden: las dos paradas intercambian sus turnos. */
export function intercambiar(ids: number[], a: number, b: number): number[] {
  if (!ids.includes(a) || !ids.includes(b)) return [...ids];
  return ids.map((x) => (x === a ? b : x === b ? a : x));
}

/** Cambio manual del orden: pone `id` justo antes de `antesDe`. */
export function moverAntesDe(ids: number[], id: number, antesDe: number): number[] {
  if (id === antesDe || !ids.includes(id) || !ids.includes(antesDe)) return [...ids];
  return ids.flatMap((x) => (x === id ? [] : x === antesDe ? [id, x] : [x]));
}

/**
 * Cambio manual del orden: pone `id` justo después de `despuesDe`
 * (o de primera si `despuesDe` es null). Devuelve la lista nueva de ids.
 */
export function moverDespuesDe(ids: number[], id: number, despuesDe: number | null): number[] {
  if (id === despuesDe || !ids.includes(id)) return [...ids];
  const resto = ids.filter((x) => x !== id);
  if (despuesDe == null) return [id, ...resto];
  const pos = resto.indexOf(despuesDe);
  if (pos < 0) return [...ids];
  return [...resto.slice(0, pos + 1), id, ...resto.slice(pos + 1)];
}
