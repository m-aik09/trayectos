import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, guardarOrden, guardarUbicacion } from '../db';
import { BuscarUbicacion, CambiarOrden, ReemplazarUbicacion } from '../componentes/CambioEnMapa';
import Mapa, { type MarcadorMapa } from '../componentes/Mapa';
import TarjetaParada from '../componentes/TarjetaParada';
import { esPrecisa, type Lugar } from '../lib/geocodificar';
import { FACTOR_CALLES, type Punto } from '../lib/geo';
import { intercambiar, longitudKm, moverAntesDe, moverDespuesDe } from '../lib/optimizar';
import { obtenerUbicacionActual } from '../lib/ubicacionActual';

/** Cambio propuesto al arrastrar o buscar: no se guarda nada hasta confirmarlo. */
type Cambio =
  | { tipo: 'orden'; id: number; otra: number; punto: Punto }
  | { tipo: 'ubicacion'; id: number; punto: Punto }
  | { tipo: 'buscar'; id: number; elegido: Lugar | null };

export default function MapaRuta() {
  const rutaId = Number(useParams().id);
  const ruta = useLiveQuery(() => db.rutas.get(rutaId), [rutaId]);
  const paradas = useLiveQuery(
    () => db.paradas.where('[rutaId+orden]').between([rutaId, -Infinity], [rutaId, Infinity]).toArray(),
    [rutaId],
  );
  const [seleccion, setSeleccion] = useState<number | null>(null);
  const [cambio, setCambio] = useState<Cambio | null>(null);
  /** Modo "Cambiar orden": se toca la parada a mover y luego la que debe ir antes de ella. */
  const [reordenando, setReordenando] = useState(false);
  const [aMover, setAMover] = useState<number | null>(null);
  const [miUbicacion, setMiUbicacion] = useState<Punto | null>(null);
  const [aviso, setAviso] = useState('');

  /** Punto nuevo que se está mostrando, sin guardar todavía. */
  const puntoPropuesto = cambio?.tipo === 'ubicacion' ? cambio.punto : cambio?.tipo === 'buscar' ? cambio.elegido?.punto : undefined;

  const marcadores: MarcadorMapa[] = useMemo(
    () =>
      (paradas ?? [])
        .map((p, i) => ({ p, numero: i + 1 }))
        .map(({ p, numero }) => ({
          p,
          numero,
          punto: p.id === cambio?.id && puntoPropuesto ? puntoPropuesto : p.lat != null && p.lng != null ? { lat: p.lat, lng: p.lng } : null,
        }))
        .filter((x): x is typeof x & { punto: Punto } => x.punto != null)
        .map(({ p, numero, punto }) => ({
          id: p.id,
          punto,
          numero,
          clase: `estado-${p.estado}`,
          aproximado: !esPrecisa(p.precision) && p.precision !== 'cruce',
          seleccionado: p.id === (cambio ? cambio.id : reordenando ? aMover : seleccion),
        })),
    [paradas, seleccion, reordenando, aMover, cambio, puntoPropuesto],
  );
  const linea = useMemo(() => {
    const pend = (paradas ?? []).filter((p) => p.estado === 'pendiente' && p.lat != null);
    const puntos = pend.map((p) => ({ lat: p.lat!, lng: p.lng! }));
    return ruta?.origen && puntos.length ? [ruta.origen, ...puntos] : puntos;
  }, [paradas, ruta?.origen]);

  const kmPendientes = linea.length > 1 ? longitudKm(null, linea) * FACTOR_CALLES : 0;

  const sinUbicar = (paradas ?? []).filter((p) => p.lat == null);
  const aproximadas = (paradas ?? []).filter((p) => p.lat != null && !esPrecisa(p.precision) && p.precision !== 'cruce').length;
  const elegida = paradas?.find((p) => p.id === seleccion);
  const numeroElegida = paradas && elegida ? paradas.indexOf(elegida) + 1 : 0;
  const paradaAMover = paradas?.find((p) => p.id === aMover);
  const numeroAMover = paradas && paradaAMover ? paradas.indexOf(paradaAMover) + 1 : 0;

  const numeroDe = (id: number) => (paradas ?? []).findIndex((p) => p.id === id) + 1;
  const paradaCambio = cambio ? paradas?.find((p) => p.id === cambio.id) : undefined;
  const otraParada = cambio?.tipo === 'orden' ? paradas?.find((p) => p.id === cambio.otra) : undefined;

  function alternarReordenar() {
    setReordenando((v) => !v);
    setCambio(null);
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
    setCambio(null);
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

  function soltarMarcador(id: number, punto: Punto, sobre: number | null) {
    setAviso('');
    setSeleccion(null);
    setCambio(sobre != null ? { tipo: 'orden', id, otra: sobre, punto } : { tipo: 'ubicacion', id, punto });
  }

  function abrirBusqueda(id: number) {
    setAviso('');
    setSeleccion(null);
    setCambio({ tipo: 'buscar', id, elegido: null });
  }

  /** Guarda el orden que resulta de soltar una parada encima de otra. */
  async function aplicarOrden(reordenar: (ids: number[], id: number, otra: number) => number[]) {
    if (!paradas || cambio?.tipo !== 'orden') return;
    const { id, otra } = cambio;
    const nuevos = reordenar(
      paradas.map((p) => p.id),
      id,
      otra,
    );
    await guardarOrden(nuevos);
    setAviso(`${paradaCambio?.nombre || 'La parada'} ahora es la ${nuevos.indexOf(id) + 1}.`);
    setCambio(null);
  }

  async function reemplazarUbicacion(lugar: Lugar) {
    if (!paradaCambio) return;
    await guardarUbicacion(paradaCambio, lugar.punto, lugar.aproximado ? 'calle' : 'manual');
    setAviso(`${paradaCambio.nombre} quedó en ${lugar.nombre}.`);
    setCambio(null);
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
        {!reordenando && marcadores.length > 0 && (
          <p>Arrastra un número sobre otro para cambiar el orden, o a otra calle para corregir su ubicación.</p>
        )}
        {!reordenando && aproximadas > 0 && <p>{aproximadas} con ubicación aproximada (borde punteado).</p>}
        {sinUbicar.length > 0 && (
          <p>
            {sinUbicar.length} sin ubicar: usa <Link to={`/ruta/${rutaId}/optimizar`}>Organizar</Link> para buscarlas.
          </p>
        )}
        {aviso && <p>{aviso}</p>}
      </div>

      <Mapa
        className="mapa-completo"
        marcadores={marcadores}
        origen={ruta?.origen}
        linea={linea}
        arrastrables={!reordenando}
        alSoltar={soltarMarcador}
        alTocarMarcador={tocarMarcador}
        alTocarMapa={() => (reordenando ? setAMover(null) : setSeleccion(null))}
        miUbicacion={miUbicacion}
        mostrar={puntoPropuesto}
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

      {cambio?.tipo === 'orden' && paradaCambio && otraParada && (
        <CambiarOrden
          numero={numeroDe(cambio.id)}
          nombre={paradaCambio.nombre}
          numeroOtra={numeroDe(cambio.otra)}
          nombreOtra={otraParada.nombre}
          alIntercambiar={() => void aplicarOrden(intercambiar)}
          alPonerAntes={() => void aplicarOrden(moverAntesDe)}
          alPonerDespues={() => void aplicarOrden(moverDespuesDe)}
          alMoverUbicacion={() => setCambio({ tipo: 'ubicacion', id: cambio.id, punto: cambio.punto })}
          alCancelar={() => setCambio(null)}
        />
      )}
      {cambio?.tipo === 'ubicacion' && paradaCambio && (
        <ReemplazarUbicacion
          parada={paradaCambio}
          numero={numeroDe(cambio.id)}
          punto={cambio.punto}
          alReemplazar={(l) => void reemplazarUbicacion(l)}
          alBuscar={() => abrirBusqueda(cambio.id)}
          alCancelar={() => setCambio(null)}
        />
      )}
      {cambio?.tipo === 'buscar' && paradaCambio && (
        <BuscarUbicacion
          key={cambio.id}
          parada={paradaCambio}
          numero={numeroDe(cambio.id)}
          elegido={cambio.elegido}
          alElegir={(elegido) => setCambio({ tipo: 'buscar', id: cambio.id, elegido })}
          alReemplazar={(l) => void reemplazarUbicacion(l)}
          alCancelar={() => setCambio(null)}
        />
      )}

      {!reordenando && !cambio && elegida && (
        <div className="hoja-inferior">
          <button className="boton-icono hoja-cerrar" aria-label="Cerrar" onClick={() => setSeleccion(null)}>
            ✕
          </button>
          <TarjetaParada parada={elegida} numero={numeroElegida} />
          <button className="boton boton-ubicacion" onClick={() => abrirBusqueda(elegida.id)}>
            🔎 Cambiar la ubicación por otra dirección
          </button>
        </div>
      )}
    </div>
  );
}
