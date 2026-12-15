import { afterEach, describe, expect, it, vi } from 'vitest';
import { extraerNucleo } from './direccion';
import {
  esLaPlaca,
  lugarDesdeInverso,
  nombreCruce,
  nombreLugar,
  patronesCruce,
  puntoDeCruce,
  tramosSegunSur,
  wazeVaDirecto,
  type ResultadoNominatim,
} from './geocodificar';
import { guardarConfigIA, leerConfigDe, leerConfigIA } from './ia';
import { intercambiar, moverAntesDe } from './optimizar';

const via = (name: string, extra: Partial<ResultadoNominatim> = {}): ResultadoNominatim => ({
  lat: '6.17',
  lon: '-75.58',
  place_rank: 26,
  category: 'highway',
  boundingbox: ['6.169', '6.171', '-75.581', '-75.579'],
  name,
  geojson: { type: 'LineString', coordinates: [[-75.58, 6.17], [-75.57, 6.17]] },
  ...extra,
});

describe('no confundir "Calle 10" con "Calle 10 Sur"', () => {
  const tramos = (direccion: string, vias: string[]) => {
    const n = extraerNucleo(direccion)!;
    return tramosSegunSur(vias.map((v) => via(v)), patronesCruce(n).principal, n.nombreVia);
  };
  it('si están las dos, usa solo la de la dirección', () => {
    expect(tramos('Calle 10 # 43A - 20', ['Calle 10', 'Calle 10 Sur', 'Calle 10 Sur'])).toMatchObject({ dudoso: false, tramos: { length: 1 } });
    expect(tramos('Calle 10 Sur # 43A - 20', ['Calle 10', 'Calle 10', 'Calle 10 Sur'])).toMatchObject({ dudoso: false, tramos: { length: 1 } });
  });
  it('a la dirección le faltaba el "Sur": se acepta la única que hay', () => {
    expect(tramos('Calle 30 # 43A - 20', ['Calle 30 Sur'])).toMatchObject({ dudoso: false, tramos: { length: 1 } });
  });
  it('la dirección dice "Sur" y el mapa solo tiene la otra: dudoso', () => {
    expect(tramos('Calle 10 Sur # 43A - 20', ['Calle 10']).dudoso).toBe(true);
  });
  it('también distingue la calle que cruza una carrera', () => {
    const n = extraerNucleo('Carrera 45 # 70 Sur - 10')!;
    const r = tramosSegunSur([via('Calle 70'), via('Calle 70 Sur')], patronesCruce(n).cruce, nombreCruce(n));
    expect(r.tramos).toHaveLength(1);
  });
});

describe('avenidas con otro nombre en el mapa', () => {
  it('reconoce la Carrera 43A aunque figure como Avenida El Poblado', () => {
    const n = extraerNucleo('Calle 10 # 43A - 20')!;
    const poblado = via('Avenida El Poblado', { namedetails: { name: 'Avenida El Poblado', alt_name: 'Avenida Poblado;Carrera 43A' } });
    const { cruce } = patronesCruce(n);
    expect(tramosSegunSur([poblado, via('Avenida Las Vegas')], cruce, nombreCruce(n))).toMatchObject({ dudoso: false, tramos: { length: 1 } });
  });
});

describe('placa exacta', () => {
  const n = extraerNucleo('Calle 10 # 43A - 20')!;
  const casa = (road: string, house_number: string) => via('', { place_rank: 30, category: 'building', address: { road, house_number } });
  it('solo si coinciden la vía y el número', () => {
    expect(esLaPlaca(casa('Calle 10', '43A-20'), n)).toBe(true);
    expect(esLaPlaca(casa('Calle 10', '# 43 A - 20'), n)).toBe(true);
    expect(esLaPlaca(casa('Calle 10', '43A-28'), n)).toBe(false);
    expect(esLaPlaca(casa('Calle 10 Sur', '43A-20'), n)).toBe(false);
    expect(esLaPlaca(casa('Calle 11', '43A-20'), n)).toBe(false);
  });
  it('un negocio sin placa no cuenta como exacto', () => {
    expect(esLaPlaca(via('Tienda', { place_rank: 30, address: { road: 'Calle 10' } }), n)).toBe(false);
  });
});

describe('esquinas', () => {
  const calle = [[{ lat: 6.17, lng: -75.6 }, { lat: 6.17, lng: -75.5 }]];
  const carrera = (lng: number) => [{ lat: 6.16, lng }, { lat: 6.18, lng }];
  it('avisa si las vías se cruzan en dos sitios lejanos', () => {
    expect(puntoDeCruce(calle, [carrera(-75.58), carrera(-75.52)])!.ambiguo).toBe(true);
    // Las dos calzadas de una misma avenida no son ambiguas.
    expect(puntoDeCruce(calle, [carrera(-75.58), carrera(-75.5801)])!.ambiguo).toBe(false);
  });
  it('Waze va directo a la esquina, pero no a una ubicación aproximada', () => {
    expect(wazeVaDirecto('cruce')).toBe(true);
    for (const p of ['calle', 'zona', 'no_encontrada', undefined] as const) expect(wazeVaDirecto(p)).toBe(false);
  });
});

describe('soltar una parada en el mapa', () => {
  const r = via('Calle 10', { address: { road: 'Calle 10', suburb: 'El Poblado', city: 'Perímetro Urbano Medellín' } });
  it('junto a una calle, queda donde se soltó', () => {
    const punto = { lat: 6.1702, lng: -75.58 };
    expect(lugarDesdeInverso(r, punto)).toEqual({ punto, metros: 0, nombre: 'Calle 10, El Poblado, Medellín' });
  });
  it('lejos de toda calle, propone la dirección real más cercana', () => {
    const l = lugarDesdeInverso(r, { lat: 6.175, lng: -75.58 });
    expect(l.punto).toEqual({ lat: 6.17, lng: -75.58 });
    expect(l.metros).toBeGreaterThan(500);
  });
  it('nombra el sitio y la placa si los hay', () => {
    expect(nombreLugar(via('Edificio Ejemplo', { address: { road: 'Calle 10', house_number: '43A-20', town: 'Envigado' } }))).toBe(
      'Edificio Ejemplo, Calle 10 # 43A-20, Envigado',
    );
  });
  it('encima de otra, intercambia los turnos o la pone antes', () => {
    expect(intercambiar([1, 2, 3, 4, 5], 2, 5)).toEqual([1, 5, 3, 4, 2]);
    expect(moverAntesDe([1, 2, 3, 4, 5], 5, 2)).toEqual([1, 5, 2, 3, 4]);
    expect(moverAntesDe([1, 2, 3, 4, 5], 1, 4)).toEqual([2, 3, 1, 4, 5]);
  });
});

describe('claves de IA', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('probar Gemini no borra la clave de Groq', () => {
    const datos = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => datos.get(k) ?? null,
      setItem: (k: string, v: string) => void datos.set(k, v),
      removeItem: (k: string) => void datos.delete(k),
    });
    const groq = { proveedor: 'groq', clave: 'clave-a', modelo: 'a' } as const;
    const gemini = { proveedor: 'gemini', clave: 'clave-b', modelo: 'b' } as const;
    // Como lo dejó la versión anterior: solo la clave en uso.
    datos.set('trayectos-ia', JSON.stringify(groq));
    guardarConfigIA(gemini);
    expect(leerConfigIA()).toEqual(gemini);
    expect(leerConfigDe('groq')).toEqual(groq);
    guardarConfigIA(null);
    expect(leerConfigDe('groq')).toBeNull();
    expect(datos.size).toBe(0);
  });
});
