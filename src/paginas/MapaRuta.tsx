import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, guardarUbicacion } from '../db';
import Mapa, { type MarcadorMapa } from '../componentes/Mapa';
import TarjetaParada from '../componentes/TarjetaParada';
import { esPrecisa } from '../lib/geocodificar';
import type { Punto } from '../lib/geo';
import { obtenerUbicacionActual } from '../lib/ubicacionActual';

export default function MapaRuta() {
  const rutaId = Number(useParams().id);
  const ruta = useLiveQuery(() => db.rutas.get(rutaId), [rutaId]);
  const paradas = useLiveQuery(
    () => db.paradas.where('[rutaId+orden]').between([rutaId, -Infinity], [rutaId, Infinity]).toArray(),
    [rutaId],
  );
  const [seleccion, setSeleccion] = useState<number | null>(null);
  const [corrigiendo, setCorrigiendo] = useState(false);
  const [miUbicacion, setMiUbicacion] = useState<Punto | null>(null);
  const [aviso, setAviso] = useState('');

  const marcadores: MarcadorMapa[] = useMemo(
    () =>
      (paradas ?? [])
        .map((p, i) => ({ p, numero: i + 1 }))
        .filter(({ p }) => p.lat != null && p.lng != null)
        .map(({ p, numero }) => ({
          id: p.id,
          punto: { lat: p.lat!, lng: p.lng! },
          numero,
          clase: `estado-${p.estado}`,
          aproximado: !esPrecisa(p.precision) && p.precision !== 'cruce',
          seleccionado: p.id === seleccion,
        })),
    [paradas, seleccion],
  );
  const linea = useMemo(() => {
    const pend = (paradas ?? []).filter((p) => p.estado === 'pendiente' && p.lat != null);
    const puntos = pend.map((p) => ({ lat: p.lat!, lng: p.lng! }));
    return ruta?.origen && puntos.length ? [ruta.origen, ...puntos] : puntos;
  }, [paradas, ruta?.origen]);

  const sinUbicar = (paradas ?? []).filter((p) => p.lat == null).length;
  const aproximadas = (paradas ?? []).filter((p) => p.lat != null && !esPrecisa(p.precision) && p.precision !== 'cruce').length;
  const elegida = paradas?.find((p) => p.id === seleccion);
  const numeroElegida = paradas && elegida ? paradas.indexOf(elegida) + 1 : 0;

  async function centrarEnMi() {
    setAviso('');
    try {
      setMiUbicacion(await obtenerUbicacionActual());
    } catch (e) {
      setAviso(e instanceof Error ? e.message : String(e));
    }
  }

  async function moverMarcador(id: number, punto: Punto) {
    const p = paradas?.find((x) => x.id === id);
    if (!p) return;
    await guardarUbicacion(p, punto, 'manual');
    setAviso(`Ubicación de ${p.nombre} corregida.`);
  }

  return (
    <div className="pagina pagina-mapa">
      <header className="barra">
        <Link to={`/ruta/${rutaId}`} className="boton-icono" aria-label="Volver a la lista">
          ←
        </Link>
        <div className="barra-titulo">
          <h1>Mapa</h1>
          <span className="pequeno">{ruta?.nombre}</span>
        </div>
      </header>

      <div className="mapa-acciones">
        <button className={`chip${corrigiendo ? ' activo' : ''}`} aria-pressed={corrigiendo} onClick={() => setCorrigiendo((v) => !v)}>
          ✋ {corrigiendo ? 'Listo' : 'Corregir ubicaciones'}
        </button>
        <button className="chip" onClick={centrarEnMi}>
          📍 Dónde estoy
        </button>
        <Link className="chip" to={`/ruta/${rutaId}/optimizar`}>
          🧭 Organizar
        </Link>
      </div>
      {(corrigiendo || aviso || sinUbicar > 0 || aproximadas > 0) && (
        <div className="mapa-avisos pequeno">
          {corrigiendo && <p>Arrastra un número hasta la puerta correcta del cliente.</p>}
          {!corrigiendo && aproximadas > 0 && <p>{aproximadas} con ubicación aproximada (borde punteado).</p>}
          {sinUbicar > 0 && (
            <p>
              {sinUbicar} sin ubicar: usa <Link to={`/ruta/${rutaId}/optimizar`}>Organizar</Link> para buscarlas.
            </p>
          )}
          {aviso && <p>{aviso}</p>}
        </div>
      )}

      <Mapa
        className="mapa-completo"
        marcadores={marcadores}
        origen={ruta?.origen}
        linea={linea}
        arrastrables={corrigiendo}
        alArrastrar={moverMarcador}
        alTocarMarcador={setSeleccion}
        alTocarMapa={() => setSeleccion(null)}
        miUbicacion={miUbicacion}
        encuadre={paradas ? 'listo' : 'cargando'}
      />

      {elegida && (
        <div className="hoja-inferior">
          <button className="boton-icono hoja-cerrar" aria-label="Cerrar" onClick={() => setSeleccion(null)}>
            ✕
          </button>
          <TarjetaParada parada={elegida} numero={numeroElegida} />
        </div>
      )}
    </div>
  );
}
