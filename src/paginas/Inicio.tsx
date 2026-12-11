import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { borrarRuta, db, type EstadoParada } from '../db';
import { resumir } from '../lib/estados';
import { respaldoVencido, ultimoRespaldo } from '../lib/respaldo';
import { usarEstadoNube } from '../lib/estadoNube';

export default function Inicio() {
  const rutas = useLiveQuery(() => db.rutas.orderBy('creadaEn').reverse().toArray(), []);
  // Avance de cada ruta: cuántas paradas ya están entregadas.
  const avance = useLiveQuery(
    () =>
      db.paradas.toArray((ps) => {
        const porRuta = new Map<number, { estado: EstadoParada; sobres: number }[]>();
        for (const p of ps) {
          if (!porRuta.has(p.rutaId)) porRuta.set(p.rutaId, []);
          porRuta.get(p.rutaId)!.push(p);
        }
        return new Map([...porRuta].map(([id, lista]) => [id, resumir(lista)]));
      }),
    [],
  );
  const [porBorrar, setPorBorrar] = useState<number | null>(null);
  const nube = usarEstadoNube();

  return (
    <div className="pagina">
      <header className="barra barra-inicio">
        <h1>Trayectos</h1>
        <div>
          {nube.fase !== 'sin_configurar' && (
            <Link
              to="/cuenta"
              className={`boton-icono icono-nube nube-${nube.fase}`}
              aria-label={`Cuenta y sincronización: ${nube.fase === 'sin_sesion' ? 'sin iniciar sesión' : nube.fase.replace('_', ' ')}`}
            >
              {nube.fase === 'sincronizando' ? '🔄' : nube.fase === 'error' || nube.fase === 'otra_cuenta' ? '⚠️' : '☁️'}
            </Link>
          )}
          <Link to="/respaldo" className="boton-icono" aria-label="Respaldo">
            💾
          </Link>
          <Link to="/ajustes" className="boton-icono" aria-label="Ajustes">
            ⚙️
          </Link>
        </div>
      </header>

      <main className="contenido">
        <Link to="/importar" className="boton boton-primario boton-grande">
          + Nueva ruta desde archivo
        </Link>

        {!!rutas?.length && respaldoVencido(ultimoRespaldo(), Date.now()) && (
          <Link to="/respaldo" className="aviso aviso-enlace">
            💾 {ultimoRespaldo() ? 'Hace más de una semana que no haces un respaldo.' : 'Aún no has hecho un respaldo.'} Tus
            rutas y fotos solo están en este celular: toca aquí para guardar una copia.
          </Link>
        )}

        {rutas && rutas.length === 0 && (
          <p className="vacio">
            Aún no hay rutas. Sube un Excel o CSV con los nombres, direcciones y teléfonos de los clientes.
          </p>
        )}

        <ul className="lista-rutas">
          {rutas?.map((r) => (
            <li key={r.id} className="tarjeta tarjeta-ruta">
              <Link to={`/ruta/${r.id}`} className="tarjeta-ruta-enlace">
                <strong>{r.nombre}</strong>
                <span className="secundario">
                  {avance?.get(r.id)?.entregadas ?? 0}/{r.totalParadas} paradas entregadas · {r.totalSobres} sobres
                  {(avance?.get(r.id)?.novedades ?? 0) > 0 && ` · ${avance!.get(r.id)!.novedades} novedades`}
                </span>
                <div className="progreso progreso-delgado">
                  <div style={{ width: `${((avance?.get(r.id)?.entregadas ?? 0) / Math.max(1, r.totalParadas)) * 100}%` }} />
                </div>
                <span className="secundario pequeno">
                  {new Date(r.creadaEn).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' })} ·{' '}
                  {r.archivo}
                </span>
              </Link>
              {porBorrar === r.id ? (
                <div className="acciones-borrar">
                  <button className="boton boton-peligro" onClick={() => borrarRuta(r.id).then(() => setPorBorrar(null))}>
                    Borrar
                  </button>
                  <button className="boton" onClick={() => setPorBorrar(null)}>
                    Cancelar
                  </button>
                </div>
              ) : (
                <button className="boton-icono" aria-label="Borrar ruta" onClick={() => setPorBorrar(r.id)}>
                  🗑
                </button>
              )}
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}
