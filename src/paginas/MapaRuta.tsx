import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, guardarOrden, guardarUbicacion } from '../db';
import Mapa, { type MarcadorMapa } from '../componentes/Mapa';
import TarjetaParada from '../componentes/TarjetaParada';
import { esPrecisa } from '../lib/geocodificar';
import { FACTOR_CALLES, type Punto } from '../lib/geo';
import { longitudKm, moverDespuesDe } from '../lib/optimizar';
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
  /** Modo "Cambiar orden": se toca la parada a mover y luego la que debe ir antes de ella. */
  const [reordenando, setReordenando] = useState(false);
  const [aMover, setAMover] = useState<number | null>(null);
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
          seleccionado: p.id === (reordenando ? aMover : seleccion),
        })),
    [paradas, seleccion, reordenando, aMover],
  );
  const linea = useMemo(() => {
    const pend = (paradas ?? []).filter((p) => p.estado === 'pendiente' && p.lat != null);
    const puntos = pend.map((p) => ({ lat: p.lat!, lng: p.lng! }));
    return ruta?.origen && puntos.length ? [ruta.origen, ...puntos] : puntos;
  }, [paradas, ruta?.origen]);

  const kmPendientes = linea.length > 1 ? longitudKm(null, linea) * FACTOR_CALLES : 0;

  const sinUbicar = (paradas ?? []).filter((p) => p.lat == null).length;
  const aproximadas = (paradas ?? []).filter((p) => p.lat != null && !esPrecisa(p.precision) && p.precision !== 'cruce').length;
  const elegida = paradas?.find((p) => p.id === seleccion);
  const numeroElegida = paradas && elegida ? paradas.indexOf(elegida) + 1 : 0;
  const paradaAMover = paradas?.find((p) => p.id === aMover);
  const numeroAMover = paradas && paradaAMover ? paradas.indexOf(paradaAMover) + 1 : 0;

  function alternarReordenar() {
    setReordenando((v) => !v);
    setCorrigiendo(false);
    setSeleccion(null);
    setAMover(null);
    setAviso('');
  }

  /** Pone la parada elegida justo después de `despuesDe` (null = primera de las pendientes). */
  async function moverA(despuesDe: number | null) {
    if (!paradas || aMover == null) return;
    const ids = paradas.map((p) => p.id);
    let anterior = despuesDe;
    if (despuesDe == null) {
      // "Primera" = antes de la primera parada pendiente (las ya atendidas se quedan arriba).
      const primeraPendiente = paradas.findIndex((p) => p.estado === 'pendiente' && p.id !== aMover);
      anterior = primeraPendiente > 0 ? paradas[primeraPendiente - 1].id : null;
      if (anterior === aMover) anterior = primeraPendiente > 1 ? paradas[primeraPendiente - 2].id : null;
    }
    const nuevos = moverDespuesDe(ids, aMover, anterior);
    await guardarOrden(nuevos);
    const nombre = paradaAMover?.nombre || 'La parada';
    setAviso(`${nombre} ahora es la ${nuevos.indexOf(aMover) + 1}.`);
    setAMover(null);
  }

  function tocarMarcador(id: number) {
    if (!reordenando) {
      setSeleccion(id);
      return;
    }
    if (aMover == null || aMover === id) {
      setAMover(aMover === id ? null : id);
      setAviso('');
      return;
    }
    void moverA(id);
  }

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
        <button className={`chip${reordenando ? ' activo' : ''}`} aria-pressed={reordenando} onClick={alternarReordenar}>
          🔢 {reordenando ? 'Listo' : 'Cambiar orden'}
        </button>
        <button
          className={`chip${corrigiendo ? ' activo' : ''}`}
          aria-pressed={corrigiendo}
          onClick={() => {
            setCorrigiendo((v) => !v);
            setReordenando(false);
            setAMover(null);
          }}
        >
          ✋ {corrigiendo ? 'Listo' : 'Corregir ubicaciones'}
        </button>
        <button className="chip" onClick={centrarEnMi}>
          📍 Dónde estoy
        </button>
        <Link className="chip" to={`/ruta/${rutaId}/optimizar`}>
          🧭 Organizar
        </Link>
      </div>
      <div className="mapa-avisos pequeno">
        {kmPendientes > 0 && <p>Recorrido pendiente: ≈ {kmPendientes.toFixed(1)} km, siguiendo los números.</p>}
        {reordenando && aMover == null && <p>Toca la parada que quieres mover.</p>}
        {corrigiendo && <p>Arrastra un número hasta la puerta correcta del cliente.</p>}
        {!corrigiendo && !reordenando && aproximadas > 0 && <p>{aproximadas} con ubicación aproximada (borde punteado).</p>}
        {sinUbicar > 0 && (
          <p>
            {sinUbicar} sin ubicar: usa <Link to={`/ruta/${rutaId}/optimizar`}>Organizar</Link> para buscarlas.
          </p>
        )}
        {aviso && <p>{aviso}</p>}
      </div>

      <Mapa
        className="mapa-completo"
        marcadores={marcadores}
        origen={ruta?.origen}
        linea={linea}
        arrastrables={corrigiendo}
        alArrastrar={moverMarcador}
        alTocarMarcador={tocarMarcador}
        alTocarMapa={() => (reordenando ? setAMover(null) : setSeleccion(null))}
        miUbicacion={miUbicacion}
        encuadre={paradas ? 'listo' : 'cargando'}
      />

      {reordenando && paradaAMover && (
        <div className="hoja-inferior hoja-mover">
          <p>
            <strong>{numeroAMover}.</strong> {paradaAMover.nombre}
          </p>
          <p className="pequeno secundario">Toca en el mapa la parada que debe ir justo antes de esta.</p>
          <button className="boton" onClick={() => void moverA(null)}>
            ⬆ Ponerla de primera
          </button>
          <button className="boton" onClick={() => setAMover(null)}>
            Cancelar
          </button>
        </div>
      )}

      {!reordenando && elegida && (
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
