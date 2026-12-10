import { describe, expect, it } from 'vitest';
import { pasaFiltro, resumir, siguientePendiente } from './estados';
import type { EstadoParada } from '../db';

const p = (id: number, orden: number, estado: EstadoParada, sobres = 1) => ({ id, orden, estado, sobres });

describe('estados de entrega', () => {
  const paradas = [
    p(1, 0, 'entregado', 2),
    p(2, 1, 'pendiente'),
    p(3, 2, 'no_entregado'),
    p(4, 3, 'pendiente', 3),
    p(5, 4, 'reprogramado'),
  ];

  it('resume el avance de la ruta', () => {
    expect(resumir(paradas)).toEqual({
      paradas: 5,
      sobres: 8,
      entregadas: 1,
      sobresEntregados: 2,
      pendientes: 2,
      novedades: 2,
    });
  });

  it('filtra por estado', () => {
    expect(paradas.filter((x) => pasaFiltro(x.estado, 'novedades')).map((x) => x.id)).toEqual([3, 5]);
    expect(paradas.filter((x) => pasaFiltro(x.estado, 'todas'))).toHaveLength(5);
  });

  it('busca la siguiente pendiente y vuelve al principio', () => {
    expect(siguientePendiente(paradas, 1)?.id).toBe(4);
    expect(siguientePendiente(paradas, 3)?.id).toBe(2);
    expect(siguientePendiente([p(1, 0, 'entregado')], 0)).toBeUndefined();
  });
});
