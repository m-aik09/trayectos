/**
 * Respaldo de todos los datos del celular (rutas, paradas, fotos y ubicaciones aprendidas)
 * en un archivo JSON, y restauración desde ese archivo. No incluye la clave de IA.
 */
import {
  db,
  type Evidencia,
  type LugarGuardado,
  type Parada,
  type Ruta,
  type Sincronizable,
  type UbicacionGuardada,
} from '../db';

export const FORMATO_RESPALDO = 'trayectos-respaldo';
export const VERSION_RESPALDO = 1;
const CLAVE_ULTIMO = 'trayectos-ultimo-respaldo';

export interface ArchivoCodificado {
  tipo: string;
  base64: string;
}

export interface EvidenciaRespaldo extends Omit<Evidencia, 'foto' | 'miniatura'> {
  foto: ArchivoCodificado;
  miniatura: ArchivoCodificado;
}

export interface Respaldo {
  formato: typeof FORMATO_RESPALDO;
  version: number;
  exportadoEn: number;
  incluyeFotos: boolean;
  rutas: Ruta[];
  paradas: Parada[];
  evidencias: EvidenciaRespaldo[];
  ubicaciones: UbicacionGuardada[];
  lugares: LugarGuardado[];
}

export interface DatosLocales {
  rutas: Ruta[];
  paradas: Parada[];
  evidencias: Evidencia[];
  ubicaciones: UbicacionGuardada[];
  lugares: LugarGuardado[];
}

// ---------- Fotos <-> texto ----------

export async function blobABase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binario = '';
  const paso = 0x8000;
  for (let i = 0; i < bytes.length; i += paso) binario += String.fromCharCode(...bytes.subarray(i, i + paso));
  return btoa(binario);
}

export function base64ABlob(base64: string, tipo: string): Blob {
  const binario = atob(base64);
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
  return new Blob([bytes], { type: tipo });
}

const codificar = async (b: Blob): Promise<ArchivoCodificado> => ({ tipo: b.type || 'image/jpeg', base64: await blobABase64(b) });

// ---------- Crear ----------

export async function armarRespaldo(datos: DatosLocales, incluirFotos: boolean, exportadoEn: number): Promise<Respaldo> {
  const evidencias: EvidenciaRespaldo[] = [];
  if (incluirFotos) {
    for (const e of datos.evidencias) {
      evidencias.push({ ...e, foto: await codificar(e.foto), miniatura: await codificar(e.miniatura) });
    }
  }
  return {
    formato: FORMATO_RESPALDO,
    version: VERSION_RESPALDO,
    exportadoEn,
    incluyeFotos: incluirFotos,
    rutas: datos.rutas,
    // Sin fotos, el contador de fotos de cada parada quedaría mal al restaurar.
    paradas: incluirFotos ? datos.paradas : datos.paradas.map((p) => ({ ...p, fotos: 0 })),
    evidencias,
    ubicaciones: datos.ubicaciones,
    lugares: datos.lugares,
  };
}

export async function leerDatosLocales(): Promise<DatosLocales> {
  const [rutas, paradas, evidencias, ubicaciones, lugares] = await Promise.all([
    db.rutas.toArray(),
    db.paradas.toArray(),
    db.evidencias.toArray(),
    db.ubicaciones.toArray(),
    db.lugares.toArray(),
  ]);
  return { rutas, paradas, evidencias, ubicaciones, lugares };
}

export async function crearRespaldo(incluirFotos: boolean): Promise<{ datos: Blob; nombre: string }> {
  const exportadoEn = Date.now();
  const respaldo = await armarRespaldo(await leerDatosLocales(), incluirFotos, exportadoEn);
  const fecha = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(exportadoEn);
  return {
    datos: new Blob([JSON.stringify(respaldo)], { type: 'application/json' }),
    nombre: `respaldo-trayectos-${fecha}${incluirFotos ? '' : '-sin-fotos'}.json`,
  };
}

// ---------- Leer y revisar ----------

const esLista = (v: unknown): v is unknown[] => Array.isArray(v);
const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

export function leerRespaldo(texto: string): Respaldo {
  let datos: unknown;
  try {
    datos = JSON.parse(texto);
  } catch {
    throw new Error('El archivo no es un respaldo de Trayectos (no se pudo leer).');
  }
  if (!esObjeto(datos) || datos.formato !== FORMATO_RESPALDO) {
    throw new Error('El archivo no es un respaldo de Trayectos.');
  }
  if (typeof datos.version !== 'number' || datos.version > VERSION_RESPALDO) {
    throw new Error('El respaldo es de una versión más nueva de la app. Actualiza la app e inténtalo de nuevo.');
  }
  for (const campo of ['rutas', 'paradas', 'evidencias', 'ubicaciones', 'lugares']) {
    if (!esLista(datos[campo])) throw new Error(`El respaldo está incompleto (falta "${campo}").`);
  }
  const r = datos as unknown as Respaldo;
  const rutaValida = (x: unknown) => esObjeto(x) && typeof x.id === 'number' && typeof x.nombre === 'string';
  const paradaValida = (x: unknown) => esObjeto(x) && typeof x.id === 'number' && typeof x.rutaId === 'number';
  const fotoValida = (x: unknown) =>
    esObjeto(x) &&
    typeof x.paradaId === 'number' &&
    esObjeto(x.foto) &&
    typeof x.foto.base64 === 'string' &&
    esObjeto(x.miniatura) &&
    typeof x.miniatura.base64 === 'string';
  if (!r.rutas.every(rutaValida) || !r.paradas.every(paradaValida) || !r.evidencias.every(fotoValida)) {
    throw new Error('El respaldo está dañado.');
  }
  return r;
}

/** Una ruta ya está en el celular si coinciden el nombre y el momento en que se creó. */
const claveRuta = (r: Pick<Ruta, 'nombre' | 'creadaEn'>) => `${r.nombre}|${r.creadaEn}`;

export interface PlanRestauracion {
  nuevas: Ruta[];
  repetidas: Ruta[];
  paradas: number;
  fotos: number;
}

export function planRestauracion(respaldo: Respaldo, existentes: Pick<Ruta, 'nombre' | 'creadaEn'>[]): PlanRestauracion {
  const ya = new Set(existentes.map(claveRuta));
  const nuevas = respaldo.rutas.filter((r) => !ya.has(claveRuta(r)));
  const ids = new Set(nuevas.map((r) => r.id));
  const paradasNuevas = new Set(respaldo.paradas.filter((p) => ids.has(p.rutaId)).map((p) => p.id));
  return {
    nuevas,
    repetidas: respaldo.rutas.filter((r) => ya.has(claveRuta(r))),
    paradas: paradasNuevas.size,
    fotos: respaldo.evidencias.filter((e) => paradasNuevas.has(e.paradaId)).length,
  };
}

// ---------- Restaurar ----------

/** Agrega al celular las rutas del respaldo que no estén ya. Devuelve cuántas rutas se agregaron. */
export async function restaurarRespaldo(respaldo: Respaldo): Promise<number> {
  const plan = planRestauracion(respaldo, await db.rutas.toArray());
  const idsRutas = new Set(plan.nuevas.map((r) => r.id));
  const paradas = respaldo.paradas.filter((p) => idsRutas.has(p.rutaId));
  const idsParadas = new Set(paradas.map((p) => p.id));
  // Las fotos se decodifican antes de abrir la transacción (dentro solo puede haber operaciones de la base).
  const fotos = respaldo.evidencias
    .filter((e) => idsParadas.has(e.paradaId))
    .map((e) => ({
      ...e,
      foto: base64ABlob(e.foto.base64, e.foto.tipo),
      miniatura: base64ABlob(e.miniatura.base64, e.miniatura.tipo),
    }));

  await db.transaction('rw', [db.rutas, db.paradas, db.evidencias, db.ubicaciones, db.lugares], async () => {
    // Se conserva el uid (así, con la sincronización, no se duplica en la nube) salvo que ya
    // exista aquí. Queda pendiente de subir con su fecha original: si la nube tiene un
    // cambio más nuevo, gana la nube.
    const paraSubir = async <T extends Sincronizable>(fila: T, tabla: typeof db.rutas | typeof db.paradas) => ({
      ...fila,
      uid: fila.uid && !(await tabla.where('uid').equals(fila.uid).count()) ? fila.uid : undefined,
      modificadoEn: fila.modificadoEn ?? Date.now(),
      sucio: 1 as const,
    });
    const nuevaRuta = new Map<number, number>();
    for (const r of plan.nuevas) {
      const { id, ...resto } = r;
      nuevaRuta.set(id, await db.rutas.add(await paraSubir(resto, db.rutas)));
    }
    const nuevaParada = new Map<number, number>();
    const fotosPorParada = new Map<number, number>();
    for (const e of fotos) fotosPorParada.set(e.paradaId, (fotosPorParada.get(e.paradaId) ?? 0) + 1);
    for (const p of paradas) {
      const { id, ...resto } = p;
      const fila = { ...resto, rutaId: nuevaRuta.get(p.rutaId)!, fotos: fotosPorParada.get(id) ?? 0 };
      nuevaParada.set(id, await db.paradas.add(await paraSubir(fila, db.paradas)));
    }
    for (const e of fotos) {
      const { id: _id, ...resto } = e;
      await db.evidencias.add({ ...resto, rutaId: nuevaRuta.get(e.rutaId)!, paradaId: nuevaParada.get(e.paradaId)! });
    }
    // Ubicaciones aprendidas: solo las que no estén ya (las del celular pueden ser más recientes).
    const ubicacionesYa = new Set(await db.ubicaciones.toCollection().primaryKeys());
    await db.ubicaciones.bulkPut(
      respaldo.ubicaciones
        .filter((u) => !ubicacionesYa.has(u.clave))
        .map((u) => ({ ...u, modificadoEn: u.modificadoEn ?? Date.now(), sucio: 1 as const })),
    );
    const lugaresYa = new Set(await db.lugares.toCollection().primaryKeys());
    await db.lugares.bulkPut(respaldo.lugares.filter((l) => !lugaresYa.has(l.clave)));
  });
  return plan.nuevas.length;
}

// ---------- Recordatorio ----------

export function ultimoRespaldo(): number | null {
  const v = Number(localStorage.getItem(CLAVE_ULTIMO));
  return Number.isFinite(v) && v > 0 ? v : null;
}

export function marcarRespaldo(momento = Date.now()) {
  localStorage.setItem(CLAVE_ULTIMO, String(momento));
}

/** Hay que recordar el respaldo si nunca se hizo o tiene más de `dias` días. */
export function respaldoVencido(ultimo: number | null, ahora: number, dias = 7) {
  return ultimo == null || ahora - ultimo > dias * 24 * 60 * 60 * 1000;
}
