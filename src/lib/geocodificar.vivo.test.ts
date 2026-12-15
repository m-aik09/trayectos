// Prueba contra OpenStreetMap real. Solo corre con `npm run test:vivo` (hace consultas a Nominatim).
// Usa esquinas públicas, nunca direcciones de clientes.
import { describe, expect, it } from 'vitest';
import { extraerNucleo } from './direccion';
import { distanciaKm } from './geo';
import { buscarCajaLugar, ubicarDireccion } from './geocodificar';

const casos = [
  ['Calle 51 # 50 - 20', 'ITAGUI'],
  ['Carrera 45 # 70 Sur - 10', 'SABANETA'],
  ['Calle 80 Sur # 60 - 10', 'LA ESTRELLA'],
];

// Vías largas con más tramos de los que entrega el servicio: la esquina debe aparecer igual.
const esquinas: [string, string, number, number][] = [
  ['Calle 10 # 43A - 20', 'MEDELLIN', 6.2100, -75.5706],
  ['Carrera 43A # 1 Sur - 50', 'MEDELLIN', 6.2025, -75.5735],
];

describe.runIf(import.meta.env.npm_lifecycle_event === 'test:vivo')('geocodificación en vivo', () => {
  it('ubica esquinas públicas del Valle de Aburrá', async () => {
    const fetchOriginal = globalThis.fetch;
    // Nominatim pide identificar la aplicación cuando no se llama desde un navegador.
    globalThis.fetch = ((url: RequestInfo | URL, init?: RequestInit) =>
      fetchOriginal(url, { ...init, headers: { 'User-Agent': 'app-trayectos-pruebas/0.1' } })) as typeof fetch;
    try {
      for (const [dir, ciudad] of casos) {
        const caja = await buscarCajaLugar(ciudad, ciudad);
        const r = await ubicarDireccion(dir, ciudad, extraerNucleo(dir), caja);
        console.log(dir, ciudad, '→', r.precision, r.punto);
        expect(['exacta', 'cruce', 'calle']).toContain(r.precision);
      }
      for (const [dir, ciudad, lat, lng] of esquinas) {
        const r = await ubicarDireccion(dir, ciudad, extraerNucleo(dir), await buscarCajaLugar('', ciudad));
        console.log(dir, ciudad, '→', r.precision, r.punto);
        expect(r.precision).toBe('cruce');
        expect(distanciaKm(r.punto!, { lat, lng })).toBeLessThan(0.3);
      }
    } finally {
      globalThis.fetch = fetchOriginal;
    }
  });
});
