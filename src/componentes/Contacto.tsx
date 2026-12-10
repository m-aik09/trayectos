import type { Parada } from '../db';
import { enlaceWaze } from '../lib/direccion';
import { esPrecisa } from '../lib/geocodificar';
import { enlaceTelefono, formatearTelefono } from '../lib/telefono';

/** Dirección (abre Waze), formas alternas de la dirección y teléfonos (abren el marcador). */
export default function Contacto({ parada: p }: { parada: Parada }) {
  return (
    <>
      {p.direccion ? (
        <a
          className="direccion"
          // Con ubicación precisa (GPS, corregida o placa exacta) Waze va a las coordenadas;
          // si no, busca la dirección por texto, que suele acertar más que una esquina aproximada.
          href={esPrecisa(p.precision) ? enlaceWaze(p.consultaWaze, p.lat, p.lng) : enlaceWaze(p.consultaWaze)}
          target="_blank"
          rel="noopener noreferrer"
        >
          <span className="direccion-icono" aria-hidden>
            📍
          </span>
          <span>
            {p.direccion}
            <span className="direccion-ayuda">Abrir en Waze</span>
          </span>
        </a>
      ) : (
        <p className="aviso">Sin dirección</p>
      )}

      {p.direccionesAlternas.length > 0 && (
        <details className="alternas">
          <summary>También viene escrita así ({p.direccionesAlternas.length})</summary>
          <ul>
            {p.direccionesAlternas.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
        </details>
      )}

      {p.telefonos.length > 0 && (
        <div className="telefonos">
          {p.telefonos.map((t) => (
            <a key={t} className="boton boton-telefono" href={enlaceTelefono(t)}>
              📞 {formatearTelefono(t)}
            </a>
          ))}
        </div>
      )}
    </>
  );
}
