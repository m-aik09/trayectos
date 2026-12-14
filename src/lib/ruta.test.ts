import { describe, expect, it } from 'vitest';
import { extraerNucleo } from './direccion';
import { enZona, nombreCruce, patronesCruce, puntoDeCruce, tramosDeVia, type ResultadoNominatim } from './geocodificar';
import { longitudKm, moverDespuesDe, ordenarEntregas, recorridoAbierto } from './optimizar';
import type { Caja } from './geo';

describe('direcciones con "Sur" en el cruce', () => {
  it('Carrera 45 # 70 Sur - 10: el sur es de la calle que cruza', () => {
    const n = extraerNucleo('Carrera 45 # 70 Sur - 10, Sabaneta')!;
    expect(n.clave).toBe('kr 45 70 10 sur');
    expect(n.nombreVia).toBe('Carrera 45');
    expect(n.placaLegible).toBe('70-10');
  });
  it('Calle 12A # 34B - 56 SUR: el sur es de la calle principal', () => {
    const n = extraerNucleo('CALLE 12A # 34B - 56 SUR, APTO 101')!;
    expect(n.nombreVia).toBe('Calle 12A Sur');
    expect(n.placaLegible).toBe('34B-56');
  });
});

describe('búsqueda de esquinas en OpenStreetMap', () => {
  const n = extraerNucleo('CALLE 12A # 34B - 56 SUR')!;

  it('arma patrones que aceptan las formas de escribir la vía', () => {
    const { principal, cruce } = patronesCruce(n);
    const rePrincipal = new RegExp(principal, 'i');
    const reCruce = new RegExp(cruce, 'i');
    for (const nombre of ['Calle 12A Sur', 'Calle 12 A Sur', 'CL 12A', 'Calle 12A']) expect(rePrincipal.test(nombre)).toBe(true);
    for (const nombre of ['Calle 12', 'Calle 12B Sur', 'Calle 112A', 'Carrera 12A']) expect(rePrincipal.test(nombre)).toBe(false);
    for (const nombre of ['Carrera 34B', 'Carrera 34 B', 'Transversal 34B']) expect(reCruce.test(nombre)).toBe(true);
    expect(reCruce.test('Calle 34B')).toBe(false);
  });

  it('nombra la vía que cruza, con el "Sur" donde corresponde', () => {
    expect(nombreCruce(n)).toBe('Carrera 34B');
    expect(nombreCruce(extraerNucleo('Carrera 45 # 70 Sur - 10')!)).toBe('Calle 70 Sur');
    expect(nombreCruce(extraerNucleo('Carrera 15 # 93 Bis - 20')!)).toBe('Calle 93 Bis');
  });

  it('encuentra el punto donde se cortan dos vías', () => {
    const calle = [[{ lat: 6.17, lng: -75.58 }, { lat: 6.17, lng: -75.57 }]];
    const carrera = [[{ lat: 6.16, lng: -75.575 }, { lat: 6.18, lng: -75.575 }]];
    const r = puntoDeCruce(calle, carrera)!;
    expect(r.distanciaKm).toBe(0);
    expect(r.punto.lat).toBeCloseTo(6.17, 5);
    expect(r.punto.lng).toBeCloseTo(-75.575, 5);
  });

  it('si no se tocan, da el punto medio y la distancia entre ellas', () => {
    const calle = [[{ lat: 6.17, lng: -75.58 }, { lat: 6.17, lng: -75.57 }]];
    const carrera = [[{ lat: 6.1705, lng: -75.5699 }, { lat: 6.18, lng: -75.5699 }]];
    const r = puntoDeCruce(calle, carrera)!;
    expect(r.distanciaKm).toBeGreaterThan(0);
    expect(r.distanciaKm).toBeLessThan(0.1);
  });

  it('solo acepta tramos con el nombre correcto', () => {
    const res = (name: string): ResultadoNominatim => ({
      lat: '6.17',
      lon: '-75.58',
      place_rank: 26,
      boundingbox: ['0', '0', '0', '0'],
      name,
      geojson: { type: 'LineString', coordinates: [[-75.58, 6.17], [-75.57, 6.17]] },
    });
    const { principal } = patronesCruce(n);
    expect(tramosDeVia([res('Calle 12A Sur'), res('Calle 12'), res('Calle 12B Sur')], principal)).toHaveLength(1);
  });

  it('descarta resultados de otra ciudad', () => {
    const caja: Caja = [6.1, -75.65, 6.2, -75.55];
    const r = (lat: number): ResultadoNominatim => ({ lat: String(lat), lon: '-75.6', place_rank: 26, boundingbox: ['0', '0', '0', '0'] });
    expect(enZona([r(6.15), r(4.6)], caja)).toHaveLength(1);
  });
});

describe('optimización del recorrido', () => {
  const inicio = { lat: 0, lng: 0 };
  // Puntos en línea desordenados: el orden óptimo es 1, 2, 3, 4.
  const puntos = [
    { id: 3, lat: 0, lng: 0.03, zona: 'A' },
    { id: 1, lat: 0, lng: 0.01, zona: 'A' },
    { id: 4, lat: 0, lng: 0.04, zona: 'A' },
    { id: 2, lat: 0, lng: 0.02, zona: 'A' },
  ];

  it('ordena puntos en línea de cerca a lejos', () => {
    expect(recorridoAbierto(inicio, puntos).map((p) => p.id)).toEqual([1, 2, 3, 4]);
  });

  it('2-opt corrige cruces que deja el vecino más cercano', () => {
    // Cuadrícula donde el vecino más cercano deja un tramo largo de regreso.
    const pts = [
      { id: 1, lat: 0, lng: 1 },
      { id: 2, lat: 0, lng: -1.1 },
      { id: 3, lat: 0, lng: 2 },
      { id: 4, lat: 0, lng: -2 },
      { id: 5, lat: 0, lng: 3 },
    ];
    const orden = recorridoAbierto(inicio, pts);
    const vecino = [1, 2, 4, 3, 5].map((id) => pts.find((p) => p.id === id)!);
    expect(longitudKm(inicio, orden)).toBeLessThanOrEqual(longitudKm(inicio, vecino));
  });

  it('respeta zonas: termina una zona antes de pasar a la otra', () => {
    const paradas = [
      { id: 1, lat: 0, lng: 0.01, zona: 'Itagüí' },
      { id: 2, lat: 0, lng: 0.05, zona: 'Envigado' },
      { id: 3, lat: 0, lng: 0.02, zona: 'Envigado' }, // cerca de Itagüí, pero es de Envigado
      { id: 4, lat: 0, lng: 0.015, zona: 'Itagüí' },
      { id: 5, zona: 'Itagüí' }, // sin ubicación: al final de su zona
    ];
    expect(ordenarEntregas(inicio, paradas, true).map((p) => p.id)).toEqual([1, 4, 5, 3, 2]);
    expect(ordenarEntregas(inicio, paradas, false).map((p) => p.id)).toEqual([1, 4, 3, 2, 5]);
  });

  it('con zonas, la última parada de una zona queda cerca de la siguiente zona', () => {
    // Antes se ordenaba cada zona sin mirar la siguiente: en Guayabal iba al norte (11),
    // bajaba al sur (12) y volvía a subir a La América. Ahora sale de Guayabal por el lado de La América.
    const inicio = { lat: 6.1690233, lng: -75.6179233 };
    const paradas = [
      { id: 1, zona: 'BELEN', lat: 6.2035742, lng: -75.601536 },
      { id: 2, zona: 'BELEN', lat: 6.22014635, lng: -75.59956945 },
      { id: 3, zona: 'BELEN', lat: 6.2248315, lng: -75.5971985 },
      { id: 4, zona: 'BELEN', lat: 6.23258525, lng: -75.60611515 },
      { id: 5, zona: 'BELEN', lat: 6.2316753, lng: -75.5814428 },
      { id: 11, zona: 'GUAYABAL', lat: 6.2469238, lng: -75.5697112 },
      { id: 12, zona: 'GUAYABAL', lat: 6.2051212, lng: -75.5820678 },
      { id: 13, zona: 'LA AMERICA', lat: 6.2514558, lng: -75.5974714 },
      { id: 14, zona: 'LA AMERICA', lat: 6.270569, lng: -75.5997905 },
    ];
    const orden = ordenarEntregas(inicio, paradas, true);
    const ids = orden.map((p) => p.id);
    expect(ids.indexOf(12)).toBeLessThan(ids.indexOf(11));
    expect(ids.indexOf(11) + 1).toBe(ids.indexOf(13));
    const antes = [1, 2, 3, 4, 5, 11, 12, 13, 14].map((id) => paradas.find((p) => p.id === id)!);
    expect(longitudKm(inicio, orden)).toBeLessThan(longitudKm(inicio, antes));
  });

  it('una parada un poco fuera del camino queda en su sitio, sin devueltas', () => {
    const pts = [
      { id: 1, lat: 0, lng: 0.01 },
      { id: 2, lat: 0, lng: 0.02 },
      { id: 3, lat: 0.004, lng: 0.025 },
      { id: 4, lat: 0, lng: 0.03 },
      { id: 5, lat: 0, lng: 0.04 },
    ];
    expect(recorridoAbierto(inicio, pts).map((p) => p.id)).toEqual([1, 2, 3, 4, 5]);
  });

  it('nunca pierde ni repite paradas, y con zonas no parte ninguna zona', () => {
    let semilla = 7;
    const azar = () => (semilla = (semilla * 16807) % 2147483647) / 2147483647;
    const muchas = Array.from({ length: 60 }, (_, i) => {
      const z = Math.floor(azar() * 5);
      return { id: i + 1, zona: `Z${z}`, lat: z * 0.03 + azar() * 0.03, lng: azar() * 0.05 };
    });
    for (const zonas of [true, false]) {
      const orden = ordenarEntregas(inicio, muchas, zonas);
      expect(new Set(orden.map((p) => p.id)).size).toBe(60);
      if (zonas) {
        const vistas = new Set<string>();
        orden.forEach((p, i) => {
          if (i > 0 && orden[i - 1].zona === p.zona) return;
          expect(vistas.has(p.zona)).toBe(false);
          vistas.add(p.zona);
        });
      }
    }
  });
});

describe('cambiar el orden a mano desde el mapa', () => {
  it('pone la parada justo después de la que se toca', () => {
    expect(moverDespuesDe([1, 2, 3, 4, 5], 5, 1)).toEqual([1, 5, 2, 3, 4]);
    expect(moverDespuesDe([1, 2, 3, 4, 5], 1, 4)).toEqual([2, 3, 4, 1, 5]);
  });
  it('sin parada anterior, la pone de primera', () => {
    expect(moverDespuesDe([1, 2, 3], 3, null)).toEqual([3, 1, 2]);
  });
  it('si se toca la misma parada, no cambia nada', () => {
    expect(moverDespuesDe([1, 2, 3], 2, 2)).toEqual([1, 2, 3]);
  });
});
