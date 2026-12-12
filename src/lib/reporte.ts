/** Reporte de una ruta: resumen, texto para WhatsApp y libro de Excel. Todo se arma en el teléfono. */
import * as XLSX from 'xlsx';
import type { EstadoParada, Parada, Ruta } from '../db';
import { ESTADOS, resumir, type Resumen } from './estados';
import { describirConfirmada } from './direccionConfirmada';
import { PRECISIONES } from './geocodificar';
import { formatearTelefono } from './telefono';
import { normalizar, tituloPropio } from './texto';

/** Hora de Colombia, con espacios normales (Intl usa espacios finos que el PDF no admite). */
const FORMATO_FECHA_HORA = new Intl.DateTimeFormat('es-CO', {
  timeZone: 'America/Bogota',
  dateStyle: 'short',
  timeStyle: 'short',
});
const FORMATO_FECHA = new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', dateStyle: 'long' });
const FORMATO_ISO = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' });

export const fechaHora = (ms: number) => FORMATO_FECHA_HORA.format(ms).replace(/\s+/g, ' ');
export const fechaLarga = (ms: number) => FORMATO_FECHA.format(ms).replace(/\s+/g, ' ');

export interface MotivoContado {
  estado: EstadoParada;
  motivo: string;
  paradas: number;
}

export interface ResumenReporte extends Resumen {
  noEntregadas: number;
  reprogramadas: number;
  fotos: number;
  motivos: MotivoContado[];
}

export function resumenReporte(paradas: Parada[]): ResumenReporte {
  const motivos = new Map<string, MotivoContado>();
  let noEntregadas = 0;
  let reprogramadas = 0;
  let fotos = 0;
  for (const p of paradas) {
    fotos += p.fotos ?? 0;
    if (p.estado === 'no_entregado') noEntregadas++;
    if (p.estado === 'reprogramado') reprogramadas++;
    if (p.estado === 'no_entregado' || p.estado === 'reprogramado') {
      const motivo = p.motivo || 'Sin motivo';
      const clave = `${p.estado}|${motivo}`;
      const m = motivos.get(clave) ?? { estado: p.estado, motivo, paradas: 0 };
      m.paradas++;
      motivos.set(clave, m);
    }
  }
  return {
    ...resumir(paradas),
    noEntregadas,
    reprogramadas,
    fotos,
    motivos: [...motivos.values()].sort((a, b) => b.paradas - a.paradas),
  };
}

/** "reporte-ruta-envigado-2026-12-10.pdf" */
export function nombreArchivo(ruta: Pick<Ruta, 'nombre'>, generadoEn: number, extension: string) {
  const base = normalizar(ruta.nombre)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
  return `reporte-${base || 'ruta'}-${FORMATO_ISO.format(generadoEn)}.${extension}`;
}

export const etiquetaEstado = (p: Pick<Parada, 'estado'>) => ESTADOS[p.estado].etiqueta;

/** Estado con su motivo: "No entregado: Cliente ausente". */
export function estadoConMotivo(p: Pick<Parada, 'estado' | 'motivo'>) {
  return p.motivo ? `${etiquetaEstado(p)}: ${p.motivo}` : etiquetaEstado(p);
}

export const telefonosLegibles = (p: Pick<Parada, 'telefonos'>) => p.telefonos.map(formatearTelefono).join(' / ');

/** "Calle 10 # 20-30 (confirmada: Carrera 12 # 5-40)" para el texto de WhatsApp. */
function direccionConConfirmada(p: Pick<Parada, 'direccion' | 'direccionConfirmada'>) {
  const confirmada = describirConfirmada(p.direccionConfirmada);
  return confirmada ? `${p.direccion} (confirmada: ${confirmada})` : p.direccion;
}

/** Lugar legible: "Envigado · San Antonio de Prado" (sin repetir si zona y ciudad coinciden). */
export function lugar(p: Pick<Parada, 'ciudad' | 'zona'>) {
  const partes = [p.ciudad, p.zona].filter(Boolean).map(tituloPropio);
  return [...new Set(partes)].join(' · ');
}

// ---------- Texto para WhatsApp ----------

export function textoResumen(ruta: Pick<Ruta, 'nombre'>, paradas: Parada[], generadoEn: number): string {
  const r = resumenReporte(paradas);
  const lineas = [
    `*Reporte de ruta: ${ruta.nombre}*`,
    fechaHora(generadoEn),
    '',
    `${ESTADOS.entregado.icono} Entregadas: ${r.entregadas} de ${r.paradas} paradas (${r.sobresEntregados} de ${r.sobres} sobres)`,
  ];
  if (r.noEntregadas) lineas.push(`${ESTADOS.no_entregado.icono} No entregadas: ${r.noEntregadas}`);
  if (r.reprogramadas) lineas.push(`${ESTADOS.reprogramado.icono} Reprogramadas: ${r.reprogramadas}`);
  if (r.pendientes) lineas.push(`${ESTADOS.pendiente.icono} Pendientes: ${r.pendientes}`);
  if (r.fotos) lineas.push(`📷 Fotos de evidencia: ${r.fotos}`);

  const numerada = paradas.map((p, i) => ({ p, n: i + 1 }));
  const novedades = numerada.filter(({ p }) => p.estado === 'no_entregado' || p.estado === 'reprogramado');
  if (novedades.length) {
    lineas.push('', '*Novedades*');
    for (const { p, n } of novedades) {
      const nota = p.nota?.trim() ? ` (${p.nota.trim().replace(/\s+/g, ' ')})` : '';
      lineas.push(`${n}. ${p.nombre || '(sin nombre)'} — ${direccionConConfirmada(p)} — ${estadoConMotivo(p)}${nota}`);
    }
  }
  const pendientes = numerada.filter(({ p }) => p.estado === 'pendiente');
  if (pendientes.length) {
    lineas.push('', '*Pendientes*');
    for (const { p, n } of pendientes) lineas.push(`${n}. ${p.nombre || '(sin nombre)'} — ${direccionConConfirmada(p)}`);
  }
  return lineas.join('\n');
}

// ---------- Excel ----------

export const COLUMNAS_PARADAS = [
  '#',
  'Estado',
  'Motivo',
  'Destinatario',
  'Documento',
  'Dirección',
  'Dirección confirmada',
  'Ciudad',
  'Zona',
  'Teléfonos',
  'Sobres',
  'Nota',
  'Hora del estado',
  'Fotos',
  'Ubicación',
  'Precisión de la ubicación',
  'Filas en el archivo',
] as const;

export function filasParadas(paradas: Parada[]): (string | number)[][] {
  return paradas.map((p, i) => [
    i + 1,
    etiquetaEstado(p),
    p.motivo ?? '',
    p.nombre,
    p.documento,
    p.direccion,
    describirConfirmada(p.direccionConfirmada),
    tituloPropio(p.ciudad),
    tituloPropio(p.zona),
    telefonosLegibles(p),
    p.sobres,
    p.nota?.trim() ?? '',
    p.actualizadoEn && p.estado !== 'pendiente' ? fechaHora(p.actualizadoEn) : '',
    p.fotos ?? 0,
    p.lat != null && p.lng != null ? `${p.lat.toFixed(6)}, ${p.lng.toFixed(6)}` : '',
    p.precision ? PRECISIONES[p.precision].etiqueta : '',
    p.filas.join(', '),
  ]);
}

export function libroReporte(ruta: Ruta, paradas: Parada[], generadoEn: number): XLSX.WorkBook {
  const r = resumenReporte(paradas);
  const resumen: (string | number)[][] = [
    ['Reporte de ruta', ruta.nombre],
    ['Generado', fechaHora(generadoEn)],
    ['Archivo original', ruta.archivo],
    ['Ruta creada', fechaHora(ruta.creadaEn)],
    [],
    ['Paradas', r.paradas],
    ['Sobres', r.sobres],
    ['Paradas entregadas', r.entregadas],
    ['Sobres entregados', r.sobresEntregados],
    ['No entregadas', r.noEntregadas],
    ['Reprogramadas', r.reprogramadas],
    ['Pendientes', r.pendientes],
    ['Fotos de evidencia', r.fotos],
  ];
  if (r.motivos.length) {
    resumen.push([], ['Motivo de la novedad', 'Paradas']);
    for (const m of r.motivos) resumen.push([`${ESTADOS[m.estado].etiqueta}: ${m.motivo}`, m.paradas]);
  }
  const hojaResumen = XLSX.utils.aoa_to_sheet(resumen);
  hojaResumen['!cols'] = [{ wch: 34 }, { wch: 40 }];

  const hojaParadas = XLSX.utils.aoa_to_sheet([[...COLUMNAS_PARADAS], ...filasParadas(paradas)]);
  hojaParadas['!cols'] = [4, 13, 26, 30, 14, 38, 14, 18, 26, 7, 30, 17, 6, 22, 18, 10].map((wch) => ({ wch }));
  hojaParadas['!autofilter'] = { ref: hojaParadas['!ref']! };

  const libro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(libro, hojaResumen, 'Resumen');
  XLSX.utils.book_append_sheet(libro, hojaParadas, 'Paradas');
  libro.Props = { Title: `Reporte de ruta: ${ruta.nombre}`, Author: 'App Trayectos' };
  return libro;
}

export function excelReporte(ruta: Ruta, paradas: Parada[], generadoEn: number): Blob {
  const datos = XLSX.write(libroReporte(ruta, paradas, generadoEn), { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return new Blob([datos], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
