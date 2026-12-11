/** Procesamiento de fotos de evidencia en el navegador (sin enviar nada a internet). */

export interface Ubicacion {
  lat: number;
  lng: number;
}

/** Ubicación actual si se consigue rápido; si no, null (la foto se guarda igual). */
export function ubicacionRapida(espera = 4000): Promise<Ubicacion | null> {
  return new Promise((resolver) => {
    if (!('geolocation' in navigator)) return resolver(null);
    const temporizador = setTimeout(() => resolver(null), espera + 500);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        clearTimeout(temporizador);
        resolver({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      },
      () => {
        clearTimeout(temporizador);
        resolver(null);
      },
      { enableHighAccuracy: true, timeout: espera, maximumAge: 60_000 },
    );
  });
}

function aBlob(lienzo: HTMLCanvasElement, calidad: number): Promise<Blob> {
  return new Promise((resolver, rechazar) =>
    lienzo.toBlob((b) => (b ? resolver(b) : rechazar(new Error('No se pudo comprimir la foto'))), 'image/jpeg', calidad),
  );
}

function dibujar(img: ImageBitmap, ladoMax: number): HTMLCanvasElement {
  const escala = Math.min(1, ladoMax / Math.max(img.width, img.height));
  const lienzo = document.createElement('canvas');
  lienzo.width = Math.round(img.width * escala);
  lienzo.height = Math.round(img.height * escala);
  lienzo.getContext('2d')!.drawImage(img, 0, 0, lienzo.width, lienzo.height);
  return lienzo;
}

/** Franja inferior con el texto de la evidencia (cliente, fecha y hora, coordenadas). */
function marcar(lienzo: HTMLCanvasElement, lineas: string[]) {
  const ctx = lienzo.getContext('2d')!;
  const fuente = Math.max(14, Math.round(lienzo.width * 0.028));
  const alto = lineas.length * fuente * 1.35 + fuente * 0.7;
  ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
  ctx.fillRect(0, lienzo.height - alto, lienzo.width, alto);
  ctx.fillStyle = '#fff';
  ctx.font = `600 ${fuente}px system-ui, sans-serif`;
  ctx.textBaseline = 'top';
  lineas.forEach((l, i) => {
    ctx.fillText(l, fuente * 0.6, lienzo.height - alto + fuente * 0.4 + i * fuente * 1.35, lienzo.width - fuente * 1.2);
  });
}

export async function procesarFoto(
  archivo: Blob,
  cliente: string,
  tomadaEn: number,
  ubicacion: Ubicacion | null,
): Promise<{ foto: Blob; miniatura: Blob }> {
  // createImageBitmap respeta la orientación EXIF de las fotos del celular.
  const img = await createImageBitmap(archivo, { imageOrientation: 'from-image' });
  try {
    const grande = dibujar(img, 1600);
    const fecha = new Date(tomadaEn).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' });
    const lineas = [cliente, fecha + (ubicacion ? `  ·  ${ubicacion.lat.toFixed(5)}, ${ubicacion.lng.toFixed(5)}` : '')];
    marcar(grande, lineas);
    const foto = await aBlob(grande, 0.8);
    const miniatura = await aBlob(dibujar(img, 320), 0.7);
    return { foto, miniatura };
  } finally {
    img.close();
  }
}

/** Reduce una foto ya guardada (para el PDF del reporte) y la devuelve como bytes JPEG. */
export async function reducirFoto(foto: Blob, ladoMax: number, calidad = 0.72): Promise<Uint8Array> {
  const img = await createImageBitmap(foto);
  try {
    const blob = await aBlob(dibujar(img, ladoMax), calidad);
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    img.close();
  }
}

/** Pide al navegador que no borre los datos de la app cuando falte espacio. */
export async function pedirAlmacenamientoPersistente() {
  try {
    if (navigator.storage?.persisted && !(await navigator.storage.persisted())) {
      await navigator.storage.persist();
    }
  } catch {
    // No es crítico: algunos navegadores no lo admiten.
  }
}
