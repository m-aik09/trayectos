import type { Punto } from './geo';

/** Ubicación actual del celular, con mensajes de error claros. */
export function obtenerUbicacionActual(): Promise<Punto> {
  return new Promise((resolver, rechazar) => {
    if (!window.isSecureContext) {
      return rechazar(
        new Error('El navegador solo da la ubicación si la app se abre con https://. Elige el punto de partida en el mapa.'),
      );
    }
    if (!('geolocation' in navigator)) return rechazar(new Error('Este navegador no permite obtener la ubicación.'));
    navigator.geolocation.getCurrentPosition(
      (pos) => resolver({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      (err) => {
        const mensajes: Record<number, string> = {
          1: 'No diste permiso de ubicación. Actívalo en los ajustes del navegador para esta app.',
          2: 'No se pudo obtener la ubicación. Revisa que el GPS esté encendido.',
          3: 'La ubicación tardó demasiado. Intenta de nuevo al aire libre.',
        };
        rechazar(new Error(mensajes[err.code] ?? err.message));
      },
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 30_000 },
    );
  });
}
