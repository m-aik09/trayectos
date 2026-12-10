import type { EstadoParada } from '../db';

export const ESTADOS: Record<EstadoParada, { etiqueta: string; icono: string }> = {
  pendiente: { etiqueta: 'Pendiente', icono: '⏳' },
  entregado: { etiqueta: 'Entregado', icono: '✅' },
  no_entregado: { etiqueta: 'No entregado', icono: '❌' },
  reprogramado: { etiqueta: 'Reprogramado', icono: '🔁' },
};

export const ORDEN_ESTADOS: EstadoParada[] = ['entregado', 'no_entregado', 'reprogramado', 'pendiente'];

export const MOTIVOS: Record<'no_entregado' | 'reprogramado', string[]> = {
  no_entregado: [
    'Cliente ausente',
    'No contesta el teléfono',
    'Dirección errada o incompleta',
    'Rechazado por el cliente',
    'Cliente no vive ahí',
    'Otro',
  ],
  reprogramado: ['El cliente pidió otro día', 'El cliente pidió otra hora', 'No alcanzó el tiempo', 'Otro'],
};

export type Filtro = 'todas' | 'pendientes' | 'entregadas' | 'novedades';

export function pasaFiltro(estado: EstadoParada, filtro: Filtro): boolean {
  switch (filtro) {
    case 'todas':
      return true;
    case 'pendientes':
      return estado === 'pendiente';
    case 'entregadas':
      return estado === 'entregado';
    case 'novedades':
      return estado === 'no_entregado' || estado === 'reprogramado';
  }
}

export interface Resumen {
  paradas: number;
  sobres: number;
  entregadas: number;
  sobresEntregados: number;
  pendientes: number;
  novedades: number;
}

export function resumir(paradas: { estado: EstadoParada; sobres: number }[]): Resumen {
  const r: Resumen = { paradas: 0, sobres: 0, entregadas: 0, sobresEntregados: 0, pendientes: 0, novedades: 0 };
  for (const p of paradas) {
    r.paradas++;
    r.sobres += p.sobres;
    if (p.estado === 'entregado') {
      r.entregadas++;
      r.sobresEntregados += p.sobres;
    } else if (p.estado === 'pendiente') r.pendientes++;
    else r.novedades++;
  }
  return r;
}

/** Siguiente parada pendiente después de `orden`, volviendo al principio si hace falta. */
export function siguientePendiente<T extends { orden: number; estado: EstadoParada; id: number }>(
  paradas: T[],
  orden: number,
): T | undefined {
  const ordenadas = [...paradas].sort((a, b) => a.orden - b.orden);
  return (
    ordenadas.find((p) => p.orden > orden && p.estado === 'pendiente') ??
    ordenadas.find((p) => p.orden < orden && p.estado === 'pendiente')
  );
}
