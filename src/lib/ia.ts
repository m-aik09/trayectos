/**
 * Lectura de fotos y PDFs escaneados con IA de visión (planes gratuitos de Groq o Google Gemini).
 * La clave la pone el usuario y se guarda solo en este celular. La imagen se envía directo
 * desde el celular al proveedor elegido; no pasa por ningún otro servidor.
 */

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

export function guardarConfigIA(c: ConfigIA | null) {
  if (c) localStorage.setItem(CLAVE_ALMACEN, JSON.stringify(c));
  else localStorage.removeItem(CLAVE_ALMACEN);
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

/** Reduce la imagen (las fotos del celular pesan mucho) y la pasa a base64. */
async function prepararImagen(imagen: Blob, ladoMax = 2800): Promise<string> {
  const bmp = await createImageBitmap(imagen, { imageOrientation: 'from-image' });
  // Las capturas de pantalla traen la letra muy pequeña: se agrandan (hasta el doble) para que la IA
  // distinga bien los dígitos. Las fotos grandes se reducen.
  const lado = Math.max(bmp.width, bmp.height);
  const escala = lado < 2400 ? Math.min(2, 2400 / lado) : Math.min(1, ladoMax / lado);
  const lienzo = document.createElement('canvas');
  lienzo.width = Math.round(bmp.width * escala);
  lienzo.height = Math.round(bmp.height * escala);
  const ctx = lienzo.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, lienzo.width, lienzo.height);
  bmp.close();
  const url = lienzo.toDataURL('image/jpeg', 0.85);
  return url.slice(url.indexOf(',') + 1);
}

export async function extraerFilasDeImagen(config: ConfigIA, imagen: Blob, senal?: AbortSignal): Promise<FilaIA[]> {
  const base64 = await prepararImagen(imagen);
  const respuesta = config.proveedor === 'groq' ? await pedirGroq(config, base64, senal) : await pedirGemini(config, base64, senal);
  return interpretarRespuesta(respuesta);
}

async function pedirGroq(config: ConfigIA, base64: string, senal?: AbortSignal): Promise<string> {
  const cuerpo = (modoJson: boolean) =>
    JSON.stringify({
      model: config.modelo,
      temperature: 0,
      max_completion_tokens: 8192,
      ...(modoJson ? { response_format: { type: 'json_object' } } : {}),
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: INSTRUCCION },
            { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${base64}` } },
          ],
        },
      ],
    });
  const pedir = (modoJson: boolean) =>
    fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.clave}`, 'Content-Type': 'application/json' },
      body: cuerpo(modoJson),
      signal: senal,
    });
  let r = await pedir(true);
  // Algunos modelos de visión no aceptan el modo JSON: se reintenta sin él.
  if (r.status === 400) r = await pedir(false);
  if (!r.ok) throw new Error(await mensajeError(r));
  const j = (await r.json()) as { choices: { message: { content: string } }[] };
  return j.choices?.[0]?.message?.content ?? '';
}

async function pedirGemini(config: ConfigIA, base64: string, senal?: AbortSignal): Promise<string> {
  const r = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(config.modelo)}:generateContent`,
    {
      method: 'POST',
      headers: { 'x-goog-api-key': config.clave, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: INSTRUCCION }, { inline_data: { mime_type: 'image/jpeg', data: base64 } }] }],
        generationConfig: { temperature: 0, responseMimeType: 'application/json' },
      }),
      signal: senal,
    },
  );
  if (!r.ok) throw new Error(await mensajeError(r));
  const j = (await r.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  return (j.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? '').join('');
}
