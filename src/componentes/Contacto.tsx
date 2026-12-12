import type { Parada } from '../db';
import { consultaWaze, enlaceWaze } from '../lib/direccion';
import { interpretarConfirmada, textoCoordenadas } from '../lib/direccionConfirmada';
import { esPrecisa } from '../lib/geocodificar';
import { enlaceTelefono, enlaceWhatsApp, esCelular, formatearTelefono } from '../lib/telefono';
import { armarMensaje, leerPlantilla } from '../lib/whatsapp';

/**
 * Dirección (abre Waze), la dirección que confirmó el cliente, formas alternas de la dirección
 * y teléfonos (abren el marcador o WhatsApp con el mensaje para confirmar la dirección).
 */
export default function Contacto({ parada: p }: { parada: Parada }) {
  const confirmada = interpretarConfirmada(p.direccionConfirmada);
  const celulares = p.telefonos.filter(esCelular);
  const mensaje = celulares.length ? armarMensaje(leerPlantilla(), p) : '';

  return (
    <>
      {confirmada && <DireccionConfirmada parada={p} confirmada={confirmada} />}

      {p.direccion ? (
        <a
          className={confirmada ? 'direccion direccion-archivo' : 'direccion'}
          // Con ubicación precisa (GPS, corregida o placa exacta) Waze va a las coordenadas;
          // si no, busca la dirección por texto, que suele acertar más que una esquina aproximada.
          // Si el cliente confirmó otra dirección, las coordenadas son de esa, no de esta.
          href={
            esPrecisa(p.precision) && !confirmada
              ? enlaceWaze(p.consultaWaze, p.lat, p.lng)
              : enlaceWaze(p.consultaWaze)
          }
          target="_blank"
          rel="noopener noreferrer"
        >
          <span className="direccion-icono" aria-hidden>
            📍
          </span>
          <span>
            {p.direccion}
            <span className="direccion-ayuda">{confirmada ? 'Dirección del archivo · Abrir en Waze' : 'Abrir en Waze'}</span>
          </span>
        </a>
      ) : (
        !confirmada && <p className="aviso">Sin dirección</p>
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
            <span key={t} className="telefono">
              <a className="boton boton-telefono" href={enlaceTelefono(t)}>
                📞 {formatearTelefono(t)}
              </a>
              {esCelular(t) && (
                <a
                  className="boton boton-whatsapp"
                  href={enlaceWhatsApp(t, mensaje)}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Escribir por WhatsApp al ${formatearTelefono(t)} para confirmar la dirección`}
                >
                  💬 WhatsApp
                </a>
              )}
            </span>
          ))}
        </div>
      )}
    </>
  );
}

function DireccionConfirmada({
  parada: p,
  confirmada: c,
}: {
  parada: Parada;
  confirmada: NonNullable<ReturnType<typeof interpretarConfirmada>>;
}) {
  let href: string;
  let titulo: string;
  let ayuda: string;
  if (c.tipo === 'coordenadas') {
    href = enlaceWaze('', c.punto.lat, c.punto.lng);
    titulo = 'Ubicación enviada por el cliente';
    ayuda = `${textoCoordenadas(c.punto)} · Abrir en Waze`;
  } else if (c.tipo === 'enlace') {
    // Enlace corto de Maps: no trae las coordenadas, así que se abre tal cual (Google Maps).
    href = c.url;
    titulo = 'Ubicación enviada por el cliente';
    ayuda = 'Abrir el enlace en Maps';
  } else {
    const consulta = consultaWaze(c.texto, p.ciudad);
    href = esPrecisa(p.precision) ? enlaceWaze(consulta, p.lat, p.lng) : enlaceWaze(consulta);
    titulo = c.texto;
    ayuda = 'Dirección confirmada · Abrir en Waze';
  }
  return (
    <a className="direccion direccion-confirmada" href={href} target="_blank" rel="noopener noreferrer">
      <span className="direccion-icono" aria-hidden>
        ✅
      </span>
      <span>
        {titulo}
        <span className="direccion-ayuda">{ayuda}</span>
      </span>
    </a>
  );
}
