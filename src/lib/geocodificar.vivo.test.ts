// Prueba contra OpenStreetMap real. Solo corre con `npm run test:vivo` (hace consultas a Nominatim).
// Usa esquinas públicas, nunca direcciones de clientes.
import { describe, expect, it } from 'vitest';
import { extraerNucleo } from './direccion';
import { buscarCajaLugar, ubicarDireccion } from './geocodificar';

const casos = [
  ['Calle 51 # 50 - 20', 'ITAGUI'],
  ['Carrera 45 # 70 Sur - 10', 'SABANETA'],
  ['Calle 80 Sur # 60 - 10', 'LA ESTRELLA'],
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
    } finally {
      globalThis.fetch = fetchOriginal;
    }
  });
});
