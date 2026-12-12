import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, moverParada, type Parada } from '../db';
import TarjetaParada from '../componentes/TarjetaParada';
import { pasaFiltro, resumir, type Filtro } from '../lib/estados';
import { normalizar, tituloPropio } from '../lib/texto';

const FILTROS: { id: Filtro; etiqueta: string }[] = [
  { id: 'todas', etiqueta: 'Todas' },
  { id: 'pendientes', etiqueta: 'Pendientes' },
  { id: 'entregadas', etiqueta: 'Entregadas' },
  { id: 'novedades', etiqueta: 'Novedades' },
];

export default function VistaRuta() {
  const rutaId = Number(useParams().id);
  // undefined = cargando, null = no existe.
  const ruta = useLiveQuery(async () => (await db.rutas.get(rutaId)) ?? null, [rutaId]);
  const paradas = useLiveQuery(
    () => db.paradas.where('[rutaId+orden]').between([rutaId, -Infinity], [rutaId, Infinity]).toArray(),
    [rutaId],
  );
  const [busqueda, setBusqueda] = useState('');
  const [ordenando, setOrdenando] = useState(false);
  // El filtro va en la URL para que se conserve al volver del detalle de una parada.
  const [params, setParams] = useSearchParams();
  const filtro = (FILTROS.find((f) => f.id === params.get('f'))?.id ?? 'todas') as Filtro;

  usarPosicionGuardada(`scroll-ruta-${rutaId}`, paradas !== undefined);

  const resumen = useMemo(() => resumir(paradas ?? []), [paradas]);

  const zonas = useMemo(() => {
    if (!paradas) return [];
    const q = normalizar(busqueda);
    const grupos: { zona: string; items: { parada: Parada; numero: number }[] }[] = [];
    paradas.forEach((parada, i) => {
      if (!pasaFiltro(parada.estado, filtro)) return;
      if (q) {
        const texto = normalizar(
          [
            parada.nombre,
            parada.direccion,
            parada.direccionConfirmada ?? '',
            parada.zona,
            parada.ciudad,
            parada.telefonos.join(' '),
          ].join(' '),
        );
        if (!texto.includes(q)) return;
      }
      const zona = parada.zona || 'Sin zona';
      let grupo = grupos.at(-1);
      if (!grupo || grupo.zona !== zona) {
        grupo = { zona, items: [] };
        grupos.push(grupo);
      }
      grupo.items.push({ parada, numero: i + 1 });
    });
    return grupos;
  }, [paradas, busqueda, filtro]);

  if (ruta === null) {
    return (
      <div className="pagina">
        <main className="contenido">
          <p className="vacio">Esta ruta no existe.</p>
          <Link to="/" className="boton">
            Volver al inicio
          </Link>
        </main>
      </div>
    );
  }

  const conteo: Record<Filtro, number> = {
    todas: resumen.paradas,
    pendientes: resumen.pendientes,
    entregadas: resumen.entregadas,
    novedades: resumen.novedades,
  };
  const avance = resumen.paradas ? (resumen.entregadas / resumen.paradas) * 100 : 0;

  return (
    <div className="pagina">
      <header className="barra">
        <Link to="/" className="boton-icono" aria-label="Volver">
          ←
        </Link>
        <div className="barra-titulo">
          <h1>{ruta?.nombre ?? '…'}</h1>
          <span className="pequeno">
            {resumen.entregadas}/{resumen.paradas} paradas · {resumen.sobresEntregados}/{resumen.sobres} sobres entregados
          </span>
        </div>
      </header>

      <div className="panel-filtros">
        <div className="progreso" role="progressbar" aria-valuenow={Math.round(avance)} aria-valuemin={0} aria-valuemax={100}>
          <div style={{ width: `${avance}%` }} />
        </div>
        <div className="filtros">
          {FILTROS.map((f) => (
            <button
              key={f.id}
              className={`chip${filtro === f.id ? ' activo' : ''}`}
              aria-pressed={filtro === f.id}
              onClick={() => setParams(f.id === 'todas' ? {} : { f: f.id }, { replace: true })}
            >
              {f.etiqueta} {conteo[f.id]}
            </button>
          ))}
        </div>
        <input
          type="search"
          placeholder="Buscar cliente, dirección o teléfono"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
        />
      </div>

      <main className="contenido">
        <div className="acciones-ruta">
          <Link className="boton boton-primario" to={`/ruta/${rutaId}/optimizar`}>
            🧭 {ruta?.optimizadaEn ? 'Reorganizar' : 'Organizar ruta'}
          </Link>
          <Link className="boton" to={`/ruta/${rutaId}/mapa`}>
            🗺 Mapa
          </Link>
          <button className={`boton${ordenando ? ' boton-activo' : ''}`} onClick={() => setOrdenando((v) => !v)}>
            ↕ {ordenando ? 'Listo' : 'Ordenar'}
          </button>
          <Link className="boton" to={`/ruta/${rutaId}/reporte`}>
            📄 Reporte
          </Link>
        </div>

        {ordenando && paradas && (
          <ol className="lista-orden">
            {paradas.map((p, i) => (
              <li key={p.id} className={`estado-${p.estado}`}>
                <span className="num">{i + 1}</span>
                <div className="lista-orden-texto">
                  <strong>{p.nombre || '(sin nombre)'}</strong>
                  <span className="pequeno secundario">
                    {tituloPropio(p.zona)} · {p.direccion}
                  </span>
                </div>
                <button
                  className="boton-icono"
                  aria-label="Subir"
                  disabled={i === 0}
                  onClick={() => moverParada(rutaId, p.id, -1)}
                >
                  ▲
                </button>
                <button
                  className="boton-icono"
                  aria-label="Bajar"
                  disabled={i === paradas.length - 1}
                  onClick={() => moverParada(rutaId, p.id, 1)}
                >
                  ▼
                </button>
              </li>
            ))}
          </ol>
        )}

        {!ordenando && zonas.map((g, i) => (
          <section key={`${g.zona}-${i}`} className="zona">
            <h2 className="zona-titulo">
              {tituloPropio(g.zona)}
              <span className="insignia">
                {g.items.length} · {g.items.reduce((s, x) => s + x.parada.sobres, 0)} sobres
              </span>
            </h2>
            {g.items.map(({ parada, numero }) => (
              <TarjetaParada key={parada.id} parada={parada} numero={numero} />
            ))}
          </section>
        ))}
        {!ordenando && paradas && zonas.length === 0 && (
          <p className="vacio">
            {busqueda
              ? 'Ninguna parada coincide con la búsqueda.'
              : filtro === 'pendientes'
                ? '🎉 No quedan paradas pendientes.'
                : 'No hay paradas en este filtro.'}
          </p>
        )}
      </main>
    </div>
  );
}

/** Guarda la posición de desplazamiento al salir y la recupera al volver (p. ej. desde el detalle). */
function usarPosicionGuardada(clave: string, listo: boolean) {
  const restaurado = useRef(false);
  useLayoutEffect(() => {
    if (!listo || restaurado.current) return;
    restaurado.current = true;
    const y = Number(sessionStorage.getItem(clave) ?? 0);
    if (y > 0) window.scrollTo(0, y);
  }, [clave, listo]);
  useEffect(() => {
    const guardar = () => sessionStorage.setItem(clave, String(window.scrollY));
    window.addEventListener('scroll', guardar, { passive: true });
    return () => window.removeEventListener('scroll', guardar);
  }, [clave]);
}
