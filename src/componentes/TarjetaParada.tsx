import { Link } from 'react-router-dom';
import type { Parada } from '../db';
import { ESTADOS } from '../lib/estados';
import Contacto from './Contacto';

export default function TarjetaParada({ parada: p, numero }: { parada: Parada; numero: number }) {
  const estado = ESTADOS[p.estado];
  const detalle = `/ruta/${p.rutaId}/parada/${p.id}`;
  return (
    <article className={`tarjeta parada estado-${p.estado}`}>
      <Link to={detalle} className="parada-cabecera">
        <span className="num">{numero}</span>
        <h3>{p.nombre || '(sin nombre)'}</h3>
        <span className={p.sobres > 1 ? 'insignia insignia-fuerte' : 'insignia'}>
          {p.sobres} {p.sobres === 1 ? 'sobre' : 'sobres'}
        </span>
      </Link>

      <Contacto parada={p} />

      <div className="parada-pie">
        <span className={`chip-estado chip-${p.estado}`}>
          {estado.icono} {estado.etiqueta}
          {p.motivo ? ` · ${p.motivo}` : ''}
        </span>
        {(p.fotos ?? 0) > 0 && <span className="insignia">📷 {p.fotos}</span>}
        {p.nota && <span className="insignia">📝</span>}
        <Link to={detalle} className="boton boton-registrar">
          {p.estado === 'pendiente' ? 'Registrar entrega' : 'Ver detalle'} ›
        </Link>
      </div>

      {(p.zona !== p.ciudad || p.documento) && (
        <div className="pequeno secundario">
          {[p.zona !== p.ciudad ? p.ciudad : '', p.documento ? `C.C. ${p.documento}` : ''].filter(Boolean).join(' · ')}
        </div>
      )}
    </article>
  );
}
