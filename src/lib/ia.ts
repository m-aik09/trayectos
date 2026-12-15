/**
 * Lectura de fotos y PDFs escaneados con IA de visión (planes gratuitos de Groq o Google Gemini).
 * La clave la pone el usuario y se guarda solo en este celular. La imagen se envía directo
 * desde el celular al proveedor elegido; no pasa por ningún otro servidor.
 */

import { separarTelefonos, tieneTelefonoValido } from './telefono';

export type ProveedorIA = 'groq' | 'gemini';

export interface ConfigIA {
  proveedor: ProveedorIA;
  clave: string;
  modelo: string;
}

export const PROVEEDORES: Record<
  ProveedorIA,
  { nombre: string; urlClave: string; preferidos: string[]; privacidad: string }
> = {
  groq: {
    nombre: 'Groq',
    urlClave: 'https://console.groq.com/keys',
    preferidos: ['qwen/qwen3.8-27b', 'qwen/qwen3.6-27b', 'meta-llama/llama-4-scout-17b-16e-instruct'],
    privacidad: 'Groq recibe la imagen con nombres, teléfonos y direcciones. Revisa su política de datos.',
  },
  gemini: {
    nombre: 'Google Gemini',
    urlClave: 'https://aistudio.google.com/apikey',
    preferidos: ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite'],
    privacidad:
      'Google recibe la imagen con nombres, teléfonos y direcciones. En el plan gratuito, Google puede usar lo que envías para mejorar sus productos.',
  },
};

const CLAVE_ALMACEN = 'trayectos-ia';

export function leerConfigIA(): ConfigIA | null {
  try {
    const c = JSON.parse(localStorage.getItem(CLAVE_ALMACEN) ?? 'null') as ConfigIA | null;
    return c?.clave && c.modelo ? c : null;
  } catch {
    return null;
  }
}

/** Una clave por proveedor, para poder comparar Groq y Gemini sin volver a pegarlas. */
const CLAVE_GUARDADAS = 'trayectos-ia-claves';

function leerGuardadas(): Partial<Record<ProveedorIA, ConfigIA>> {
  let guardadas: Partial<Record<ProveedorIA, ConfigIA>> = {};
  try {
    guardadas = JSON.parse(localStorage.getItem(CLAVE_GUARDADAS) ?? '{}') ?? {};
  } catch {
    /* dañado: se empieza de nuevo */
  }
  const enUso = leerConfigIA();
  return enUso ? { ...guardadas, [enUso.proveedor]: enUso } : guardadas;
}

/** Clave y modelo guardados para un proveedor, aunque no sea el que está en uso. */
export function leerConfigDe(proveedor: ProveedorIA): ConfigIA | null {
  return leerGuardadas()[proveedor] ?? null;
}

/** Pone en uso un proveedor (sin olvidar la clave del otro). Con null borra todas las claves. */
export function guardarConfigIA(c: ConfigIA | null) {
  if (c) {
    localStorage.setItem(CLAVE_GUARDADAS, JSON.stringify({ ...leerGuardadas(), [c.proveedor]: c }));
    localStorage.setItem(CLAVE_ALMACEN, JSON.stringify(c));
  } else {
    localStorage.removeItem(CLAVE_GUARDADAS);
    localStorage.removeItem(CLAVE_ALMACEN);
  }
}

// ---------- Modelos disponibles ----------

const NO_VISION = /(whisper|tts|guard|embed|imagen|image-generation|-image|live|audio|orpheus|compound|prompt-guard)/i;
const VISION_GROQ = /(vision|scout|maverick|qwen.*(vl|27b|3\.[5-9])|muse|llava|gemma-?[3-9])/i;

/** Ordena poniendo primero los modelos preferidos (si existen). */
export function ordenarModelos(ids: string[], preferidos: string[]): string[] {
  const rango = (id: string) => {
    const i = preferidos.indexOf(id);
    return i < 0 ? preferidos.length : i;
  };
  return [...ids].sort((a, b) => rango(a) - rango(b) || b.localeCompare(a, undefined, { numeric: true }));
}

export async function listarModelos(proveedor: ProveedorIA, clave: string): Promise<string[]> {
  if (proveedor === 'groq') {
    const r = await fetch('https://api.groq.com/openai/v1/models', { headers: { Authorization: `Bearer ${clave}` } });
    if (!r.ok) throw new Error(await mensajeError(r));
    const ids = ((await r.json()) as { data: { id: string }[] }).data.map((m) => m.id).filter((id) => !NO_VISION.test(id));
    const vision = ids.filter((id) => VISION_GROQ.test(id));
    return ordenarModelos(vision.length ? vision : ids, PROVEEDORES.groq.preferidos);
  }
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', {
    headers: { 'x-goog-api-key': clave },
  });
  if (!r.ok) throw new Error(await mensajeError(r));
  const modelos = ((await r.json()) as { models: { name: string; supportedGenerationMethods?: string[] }[] }).models;
  const ids = modelos
    .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
    .map((m) => m.name.replace(/^models\//, ''))
    .filter((id) => /gemini|gemma/i.test(id) && !NO_VISION.test(id));
  return ordenarModelos(ids, PROVEEDORES.gemini.preferidos);
}

async function mensajeError(r: Response): Promise<string> {
  let detalle = '';
  try {
    const j = await r.json();
    detalle = j?.error?.message ?? JSON.stringify(j).slice(0, 200);
  } catch {
    /* sin cuerpo */
  }
  if (r.status === 401 || r.status === 403) return `La clave no es válida o no tiene permiso (${r.status}). ${detalle}`;
  if (r.status === 429) return `Se agotó el cupo gratuito por ahora (429). Espera un rato o cambia de proveedor. ${detalle}`;
  return `El proveedor respondió ${r.status}. ${detalle}`;
}

// ---------- Extracción ----------

export interface FilaIA {
  nombre: string;
  documento: string;
  telefono: string;
  ciudad: string;
  zona: string;
  direccion: string;
}

export const INSTRUCCION = `Eres un transcriptor de documentos. La imagen es una lista o tabla de envíos de sobres en Colombia.
Extrae CADA fila de la tabla como un objeto, en el mismo orden en que aparecen.
Reglas:
- No omitas filas y NO unas filas repetidas: si un cliente aparece varias veces, repítelo tantas veces como aparezca.
- Copia el texto EXACTAMENTE como está escrito (no corrijas ortografía, no completes ni reordenes direcciones, no inventes datos).
- Si una celda ocupa dos renglones, únela en un solo texto.
- Si un dato no existe, usa "".
- "zona" es el barrio, sector o corregimiento solo si hay una columna para eso.
- Cada dato sale de SU columna: mira el encabezado de la columna y no tomes el valor de la columna vecina.
- "documento" es la columna de cédula o identificación (C.I., C.C., Cédula, Documento, NIT, por ejemplo "C.I. destinatario").
- "telefono" es la columna de teléfono (Teléfono, Tel., Celular, Móvil, por ejemplo "Teléfono dest."). NUNCA pongas la cédula en "telefono" ni el teléfono en "documento".
- En Colombia un celular tiene 10 dígitos y empieza por 3 (300 123 4567); a veces viene con 57 delante (12 dígitos: 573001234567). Una cédula suele tener de 6 a 10 dígitos y, si tiene 10, empieza por 1.
- Copia TODOS los dígitos de cada teléfono y de cada cédula, sin cortar ninguno y sin quitar el 57. Si una celda trae varios teléfonos, sepáralos con " / ".
- Ignora títulos, encabezados, totales, firmas y sellos.
Responde SOLO con JSON con esta forma:
{"filas":[{"nombre":"","documento":"","telefono":"","ciudad":"","zona":"","direccion":""}]}`;

/** Saca el JSON de la respuesta del modelo (aunque venga con texto o ``` alrededor). */
export function interpretarRespuesta(texto: string): FilaIA[] {
  const inicio = texto.indexOf('{');
  const fin = texto.lastIndexOf('}');
  const inicioLista = texto.indexOf('[');
  let datos: unknown;
  try {
    if (inicio >= 0 && fin > inicio && (inicioLista < 0 || inicio < inicioLista)) datos = JSON.parse(texto.slice(inicio, fin + 1));
    else if (inicioLista >= 0) datos = JSON.parse(texto.slice(inicioLista, texto.lastIndexOf(']') + 1));
  } catch {
    throw new Error('La IA no devolvió una tabla válida. Intenta con una foto más nítida.');
  }
  const lista = Array.isArray(datos) ? datos : (datos as { filas?: unknown })?.filas;
  if (!Array.isArray(lista)) throw new Error('La IA no devolvió una tabla válida. Intenta con una foto más nítida.');
  const texto_ = (v: unknown) => (v == null ? '' : String(v).replace(/\s+/g, ' ').trim());
  return lista
    .map((f) => {
      const o = (f ?? {}) as Record<string, unknown>;
      return {
        nombre: texto_(o.nombre),
        documento: texto_(o.documento),
        telefono: texto_(o.telefono),
        ciudad: texto_(o.ciudad),
        zona: texto_(o.zona),
        direccion: texto_(o.direccion),
      };
    })
    .filter((f) => f.nombre || f.direccion);
}

/** Convierte las filas leídas por la IA en una "hoja" con encabezados, igual que un Excel. */
export function filasIAaTabla(filas: FilaIA[]): unknown[][] {
  return [
    ['Destinatario', 'Documento', 'Teléfono', 'Ciudad', 'Zona', 'Dirección'],
    ...filas.map((f) => [f.nombre, f.documento, f.telefono, f.ciudad, f.zona, f.direccion]),
  ];
}

// ---------- Segunda pasada: solo la columna de teléfono ----------

/**
 * En tablas anchas (muchas columnas) la IA lee bien casi todo, pero se come o se inventa el último
 * dígito de los teléfonos. Leyendo solo un pedazo de la tabla (una franja vertical) que contiene la
 * columna de teléfono, los copia completos. La franja no sabe en qué columna está: se prueban varias.
 */
export const INSTRUCCION_TELEFONOS = `La imagen es un pedazo de una tabla de envíos en Colombia.
Si en esta imagen se ve COMPLETA la columna de teléfono (encabezado "Teléfono", "Tel.", "Celular", "Móvil" o parecido, con los números enteros, sin cortar), copia sus valores de arriba hacia abajo: uno por cada fila de datos, en el mismo orden, sin saltarte filas. Si una fila no tiene teléfono, pon "".
Copia cada número dígito por dígito, completo (un celular con 57 tiene 12 dígitos: 573001234567).
Si la columna de teléfono no aparece o está cortada, responde {"telefonos":[]}.
Responde SOLO con JSON: {"telefonos":["...","..."]}`;

/** Franjas verticales (en fracción del ancho): toda columna de hasta el 10 % del ancho cabe entera en alguna. */
export const FRANJAS: [number, number][] = [
  [0, 0.4],
  [0.3, 0.7],
  [0.6, 1],
];

/** Lista de teléfonos de la respuesta de la segunda pasada ([] si no se entiende). */
export function interpretarTelefonos(texto: string): string[] {
  try {
    const inicio = texto.search(/[[{]/);
    if (inicio < 0) return [];
    const datos = JSON.parse(texto.slice(inicio, Math.max(texto.lastIndexOf('}'), texto.lastIndexOf(']')) + 1)) as unknown;
    const lista = Array.isArray(datos) ? datos : (datos as { telefonos?: unknown })?.telefonos;
    return Array.isArray(lista) ? lista.map((t) => (t == null ? '' : String(t).trim())) : [];
  } catch {
    return [];
  }
}

/**
 * De las listas de la segunda pasada, la que sirve: una entrada por fila (si no, no se sabe a qué fila
 * va cada número) y números válidos en al menos la mitad; si hay varias, la que más válidos tenga.
 * Devuelve su posición, o -1.
 */
export function elegirLista(filas: FilaIA[], listas: string[][]): number {
  const validos = (l: string[]) => l.filter(tieneTelefonoValido).length;
  let mejor = -1;
  listas.forEach((l, i) => {
    if (l.length === filas.length && validos(l) >= filas.length / 2 && (mejor < 0 || validos(l) > validos(listas[mejor]))) mejor = i;
  });
  return mejor;
}

const mismoTelefono = (a: string, b: string) => separarTelefonos(a).join(' ') === separarTelefonos(b).join(' ');

/** true si alguna fila trae un teléfono válido distinto en la primera lectura y en la lista. */
export function hayDesacuerdo(filas: FilaIA[], lista: string[]): boolean {
  return filas.some((f, i) => tieneTelefonoValido(f.telefono) && tieneTelefonoValido(lista[i]) && !mismoTelefono(f.telefono, lista[i]));
}

/**
 * Pone en cada fila el mejor teléfono entre la primera lectura y la lista de la segunda pasada.
 * Si las dos traen un número válido y no coinciden, decide la lectura de desempate (gana el que
 * coincida con ella); sin desempate, o si no coincide con ninguna, se queda la segunda pasada.
 * Un teléfono que no sea válido nunca reemplaza al de la primera lectura.
 */
export function combinarTelefonos(filas: FilaIA[], lista: string[] | null, desempate?: string[] | null): FilaIA[] {
  if (!lista || lista.length !== filas.length) return filas;
  const tercero = desempate && desempate.length === filas.length ? desempate : null;
  return filas.map((f, i) => {
    const nuevo = lista[i];
    if (!tieneTelefonoValido(nuevo) || mismoTelefono(f.telefono, nuevo)) return f;
    if (tieneTelefonoValido(f.telefono) && tercero && mismoTelefono(f.telefono, tercero[i])) return f;
    return { ...f, telefono: nuevo };
  });
}

// ---------- Preparación de la imagen ----------

/**
 * Caja con el contenido de la imagen (en escala de grises, 0-255): quita los márgenes del color de
 * fondo y las barras sólidas (barra de estado o de navegación de una captura de pantalla).
 * Devuelve null si no vale la pena recortar.
 */
export function cajaContenido(
  gris: ArrayLike<number>,
  ancho: number,
  alto: number,
): { x: number; y: number; ancho: number; alto: number } | null {
  const histograma = new Array<number>(32).fill(0);
  for (let i = 0; i < gris.length; i++) histograma[gris[i] >> 3]++;
  const fondo = histograma.indexOf(Math.max(...histograma)) * 8 + 4;
  const tinta = (v: number) => Math.abs(v - fondo) > 60;

  const filaUtil: boolean[] = [];
  for (let y = 0; y < alto; y++) {
    let n = 0;
    for (let x = 0; x < ancho; x++) if (tinta(gris[y * ancho + x])) n++;
    filaUtil.push(n > 0 && n / ancho < 0.85);
  }
  const y0 = filaUtil.indexOf(true);
  const y1 = filaUtil.lastIndexOf(true);
  if (y0 < 0) return null;
  const altoContenido = y1 - y0 + 1;

  let x0 = -1;
  let x1 = -1;
  for (let x = 0; x < ancho; x++) {
    let n = 0;
    for (let y = y0; y <= y1; y++) if (filaUtil[y] && tinta(gris[y * ancho + x])) n++;
    // Una columna de píxeles con tinta en casi toda la altura es una barra o un borde, no texto.
    if (n > 0 && n / altoContenido < 0.85) {
      if (x0 < 0) x0 = x;
      x1 = x;
    }
  }
  if (x0 < 0) return null;

  const margen = Math.round(Math.max(ancho, alto) * 0.01) + 2;
  const caja = {
    x: Math.max(0, x0 - margen),
    y: Math.max(0, y0 - margen),
    ancho: Math.min(ancho, x1 + margen + 1) - Math.max(0, x0 - margen),
    alto: Math.min(alto, y1 + margen + 1) - Math.max(0, y0 - margen),
  };
  const area = (caja.ancho * caja.alto) / (ancho * alto);
  if (area > 0.9 || area < 0.01) return null;
  return caja;
}

/** Tamaño final de la tabla recortada: la letra se agranda hasta 3 veces, con un tope de 6 megapíxeles. */
export function escalaLectura(ancho: number, alto: number): number {
  return Math.min(3, 4600 / ancho, Math.sqrt(6_000_000 / (ancho * alto)));
}

/** Recorta los márgenes y ajusta el tamaño para que la IA lea bien la letra. */
async function prepararLienzo(imagen: Blob): Promise<HTMLCanvasElement> {
  const bmp = await createImageBitmap(imagen, { imageOrientation: 'from-image' });
  try {
    // El recorte se calcula sobre una copia pequeña (más rápido).
    const reduccion = Math.min(1, 800 / Math.max(bmp.width, bmp.height));
    const chico = document.createElement('canvas');
    chico.width = Math.max(1, Math.round(bmp.width * reduccion));
    chico.height = Math.max(1, Math.round(bmp.height * reduccion));
    const ctxChico = chico.getContext('2d', { willReadFrequently: true })!;
    ctxChico.drawImage(bmp, 0, 0, chico.width, chico.height);
    const { data } = ctxChico.getImageData(0, 0, chico.width, chico.height);
    const gris = new Uint8ClampedArray(chico.width * chico.height);
    for (let i = 0; i < gris.length; i++) gris[i] = (data[i * 4] * 299 + data[i * 4 + 1] * 587 + data[i * 4 + 2] * 114) / 1000;
    const caja = cajaContenido(gris, chico.width, chico.height);
    const origen = caja
      ? { x: caja.x / reduccion, y: caja.y / reduccion, ancho: caja.ancho / reduccion, alto: caja.alto / reduccion }
      : { x: 0, y: 0, ancho: bmp.width, alto: bmp.height };

    const escala = escalaLectura(origen.ancho, origen.alto);
    const lienzo = document.createElement('canvas');
    lienzo.width = Math.round(origen.ancho * escala);
    lienzo.height = Math.round(origen.alto * escala);
    const ctx = lienzo.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, lienzo.width, lienzo.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bmp, origen.x, origen.y, origen.ancho, origen.alto, 0, 0, lienzo.width, lienzo.height);
    return lienzo;
  } finally {
    bmp.close();
  }
}

/** JPEG en base64 de una franja vertical del lienzo (desde/hasta en fracción del ancho). */
function aBase64(lienzo: HTMLCanvasElement, desde = 0, hasta = 1): string {
  let fuente = lienzo;
  if (desde > 0 || hasta < 1) {
    const x = Math.round(lienzo.width * desde);
    fuente = document.createElement('canvas');
    fuente.width = Math.round(lienzo.width * hasta) - x;
    fuente.height = lienzo.height;
    fuente.getContext('2d')!.drawImage(lienzo, x, 0, fuente.width, fuente.height, 0, 0, fuente.width, fuente.height);
  }
  // Groq acepta imágenes de hasta 4 MB en base64.
  for (const calidad of [0.85, 0.7, 0.55]) {
    const url = fuente.toDataURL('image/jpeg', calidad);
    const base64 = url.slice(url.indexOf(',') + 1);
    if (base64.length < 3_800_000 || calidad === 0.55) return base64;
  }
  return '';
}

// ---------- Lectura ----------

/**
 * Lee una foto o página: primero la tabla completa y luego, aparte, la columna de teléfono.
 * `avisar` recibe mensajes para mostrar mientras tanto (por ejemplo, la espera por el cupo gratuito).
 */
export async function extraerFilasDeImagen(
  config: ConfigIA,
  imagen: Blob,
  senal?: AbortSignal,
  avisar?: (mensaje: string) => void,
): Promise<FilaIA[]> {
  const lienzo = await prepararLienzo(imagen);
  avisar?.('Leyendo la tabla…');
  const filas = interpretarRespuesta(await pedirIA(config, INSTRUCCION, aBase64(lienzo), 8192, senal, avisar));
  if (!filas.some((f) => f.telefono)) return filas;

  avisar?.('Revisando los teléfonos…');
  const leerFranja = async ([desde, hasta]: [number, number]) =>
    interpretarTelefonos(await pedirIA(config, INSTRUCCION_TELEFONOS, aBase64(lienzo, desde, hasta), 2048, senal, avisar));
  const listas: string[][] = [];
  for (const franja of FRANJAS) listas.push(await leerFranja(franja));
  const elegida = elegirLista(filas, listas);
  if (elegida < 0) return filas;

  // Si la primera lectura y la franja no coinciden en algún número, se desempata con una franja
  // corrida un poco hacia cada lado (la que traiga una entrada por fila).
  let desempate: string[] | null = null;
  if (hayDesacuerdo(filas, listas[elegida])) {
    avisar?.('Comparando los teléfonos que no coinciden…');
    const [desde, hasta] = FRANJAS[elegida];
    for (const corrimiento of [-0.1, 0.1]) {
      const d = Math.min(Math.max(desde + corrimiento, 0), 1 - (hasta - desde));
      if (Math.abs(d - desde) < 0.01) continue; // en el borde: sería la misma franja
      const lista = await leerFranja([d, d + (hasta - desde)]);
      if (lista.length === filas.length) {
        desempate = lista;
        break;
      }
    }
  }
  return combinarTelefonos(filas, listas[elegida], desempate);
}

const esperar = (ms: number, senal?: AbortSignal) =>
  new Promise<void>((ok, mal) => {
    const t = setTimeout(ok, ms);
    senal?.addEventListener('abort', () => {
      clearTimeout(t);
      mal(new DOMException('Cancelado', 'AbortError'));
    });
  });

/** Segundos a esperar según la respuesta 429 ("try again in 6.36s", "retryDelay": "30s", Retry-After). */
export function segundosDeEspera(cuerpo: string, retryAfter: string | null): number {
  const m = cuerpo.match(/try again in (?:(\d+)m)?([\d.]+)s/i) ?? cuerpo.match(/"retryDelay"\s*:\s*"([\d.]+)s"/);
  let s = 20;
  if (m && m.length === 3) s = Number(m[1] ?? 0) * 60 + Number(m[2]);
  else if (m) s = Number(m[1]);
  else if (retryAfter && !Number.isNaN(Number(retryAfter))) s = Number(retryAfter);
  return Math.min(90, Math.max(2, Math.ceil(s) + 1));
}

/** Envía la imagen al proveedor. Si se agotó el cupo por minuto (429), espera y reintenta. */
async function pedirIA(
  config: ConfigIA,
  instruccion: string,
  base64: string,
  maxTokens: number,
  senal?: AbortSignal,
  avisar?: (mensaje: string) => void,
): Promise<string> {
  for (let intento = 0; ; intento++) {
    const r = config.proveedor === 'groq' ? await pedirGroq(config, instruccion, base64, maxTokens, senal) : await pedirGemini(config, instruccion, base64, senal);
    if (r.status === 429 && intento < 6) {
      const cuerpo = await r.text();
      const s = segundosDeEspera(cuerpo, r.headers.get('retry-after'));
      avisar?.(`Se llenó el cupo gratuito por minuto: sigo en ${s} s…`);
      await esperar(s * 1000, senal);
      continue;
    }
    // Gemini gratuito responde 503 cuando está saturado: suele pasar en unos segundos.
    if (r.status === 503 && intento < 3) {
      avisar?.('El servicio de IA está ocupado: reintento en unos segundos…');
      await esperar(5000 * (intento + 1), senal);
      continue;
    }
    if (!r.ok) throw new Error(await mensajeError(r));
    const j = await r.json();
    if (config.proveedor === 'groq') return (j as { choices: { message: { content: string } }[] }).choices?.[0]?.message?.content ?? '';
    const partes = (j as { candidates?: { content?: { parts?: { text?: string }[] } }[] }).candidates?.[0]?.content?.parts ?? [];
    return partes.map((p) => p.text ?? '').join('');
  }
}

async function pedirGroq(config: ConfigIA, instruccion: string, base64: string, maxTokens: number, senal?: AbortSignal): Promise<Response> {
  const pedir = (modoJson: boolean) =>
    fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.clave}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: config.modelo,
        temperature: 0,
        max_completion_tokens: maxTokens,
        ...(modoJson ? { response_format: { type: 'json_object' } } : {}),
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: instruccion },
              { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${base64}` } },
            ],
          },
        ],
      }),
      signal: senal,
    });
  const r = await pedir(true);
  // Algunos modelos de visión no aceptan el modo JSON: se reintenta sin él.
  return r.status === 400 ? pedir(false) : r;
}

function pedirGemini(config: ConfigIA, instruccion: string, base64: string, senal?: AbortSignal): Promise<Response> {
  return fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(config.modelo)}:generateContent`, {
    method: 'POST',
    headers: { 'x-goog-api-key': config.clave, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: instruccion }, { inline_data: { mime_type: 'image/jpeg', data: base64 } }] }],
      generationConfig: { temperature: 0, responseMimeType: 'application/json' },
    }),
    signal: senal,
  });
}
