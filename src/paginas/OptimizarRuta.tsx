import { useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, guardarOrden, type Parada } from '../db';
import Mapa, { type MarcadorMapa } from '../componentes/Mapa';
import { FACTOR_CALLES, type Punto } from '../lib/geo';
import { direccionAUbicar } from '../lib/direccionConfirmada';
import { esAutomatica, esPrecisa, PRECISIONES, type Precision } from '../lib/geocodificar';
import { longitudKm, ordenarEntregas } from '../lib/optimizar';
import { obtenerUbicacionActual } from '../lib/ubicacionActual';
import { ubicarParadas, type ProgresoUbicacion } from '../lib/ubicarRuta';

type Paso = 'origen' | 'ubicando' | 'resultado';

interface Propuesta {
  ids: number[];
  kmAntes: number;
  kmDespues: number;
}

const tienePunto = (p: Parada): p is Parada & Punto => p.lat != null && p.lng != null;

export default function OptimizarRuta() {
  const rutaId = Number(useParams().id);
  const navegar = useNavigate();
  const ruta = useLiveQuery(() => db.rutas.get(rutaId), [rutaId]);
  const paradas = useLiveQuery(
    () => db.paradas.where('[rutaId+orden]').between([rutaId, -Infinity], [rutaId, Infinity]).toArray(),
    [rutaId],
  );

  const [paso, setPaso] = useState<Paso>('origen');
  const [origen, setOrigen] = useState<Punto | null>(null);
  const [eligiendoEnMapa, setEligiendoEnMapa] = useState(false);
  const [respetarZonas, setRespetarZonas] = useState<boolean | null>(null);
  const [rebuscar, setRebuscar] = useState(false);
  const [buscandoGps, setBuscandoGps] = useState(false);
  const [error, setError] = useState('');
  const [progreso, setProgreso] = useState<ProgresoUbicacion | null>(null);
  const [propuesta, setPropuesta] = useState<Propuesta | null>(null);
  const cancelador = useRef<AbortController | null>(null);

  const zonas = respetarZonas ?? ruta?.respetarZonas ?? true;
  const pendientes = useMemo(() => (paradas ?? []).filter((p) => p.estado === 'pendiente'), [paradas]);
  const automaticas = pendientes.filter((p) => p.lat != null && esAutomatica(p.precision)).length;
  const sinUbicar = pendientes.filter((p) => p.lat == null && direccionAUbicar(p)).length + (rebuscar ? automaticas : 0);

  async function usarGps() {
    setError('');
    setBuscandoGps(true);
    try {
      setOrigen(await obtenerUbicacionActual());
      setEligiendoEnMapa(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBuscandoGps(false);
    }
  }

  async function calcular() {
    if (!origen || !paradas) return;
    setError('');
    setPaso('ubicando');
    const control = new AbortController();
    cancelador.current = control;
    try {
      await ubicarParadas(pendientes, setProgreso, control.signal, rebuscar);
    } catch (e) {
      if (control.signal.aborted) {
        setPaso('origen');
        return;
      }
      setError(`Hubo un problema ubicando direcciones: ${e instanceof Error ? e.message : String(e)}`);
    }

    // Se leen de nuevo para tener las coordenadas recién guardadas.
    const actuales = await db.paradas.where('[rutaId+orden]').between([rutaId, -Infinity], [rutaId, Infinity]).toArray();
    const atendidas = actuales.filter((p) => p.estado !== 'pendiente');
    const porOrdenar = actuales.filter((p) => p.estado === 'pendiente');
    const ordenadas = ordenarEntregas(origen, porOrdenar, zonas);
    setPropuesta({
      ids: [...atendidas, ...ordenadas].map((p) => p.id),
      kmAntes: longitudKm(origen, porOrdenar.filter(tienePunto)) * FACTOR_CALLES,
      kmDespues: longitudKm(origen, ordenadas.filter(tienePunto)) * FACTOR_CALLES,
    });
    setPaso('resultado');
  }

  async function aplicar() {
    if (!propuesta || !origen) return;
    await guardarOrden(propuesta.ids);
    await db.rutas.update(rutaId, { origen, optimizadaEn: Date.now(), respetarZonas: zonas });
    // Se abre el mapa con el orden que quedó; ahí se puede cambiar tocando las paradas.
    navegar(`/ruta/${rutaId}/mapa`, { replace: true });
  }

  // Marcadores para el mapa según el paso.
  const porId = useMemo(() => new Map((paradas ?? []).map((p) => [p.id, p])), [paradas]);
  const ordenVista: Parada[] = useMemo(() => {
    if (paso === 'resultado' && propuesta) return propuesta.ids.map((id) => porId.get(id)!).filter(Boolean);
    return paradas ?? [];
  }, [paso, propuesta, porId, paradas]);
  const marcadores: MarcadorMapa[] = useMemo(
    () =>
      ordenVista
        .map((p, i) => ({ p, numero: i + 1 }))
        .filter(({ p }) => tienePunto(p))
        .map(({ p, numero }) => ({
          id: p.id,
          punto: { lat: p.lat!, lng: p.lng! },
          numero,
          clase: `estado-${p.estado}`,
          aproximado: !esPrecisa(p.precision) && p.precision !== 'cruce',
        })),
    [ordenVista],
  );
  const linea = useMemo(() => {
    if (paso !== 'resultado' || !origen) return undefined;
    return [origen, ...ordenVista.filter((p) => p.estado === 'pendiente' && tienePunto(p)).map((p) => ({ lat: p.lat!, lng: p.lng! }))];
  }, [paso, origen, ordenVista]);

  const conteoPrecision = useMemo(() => {
    const c: Partial<Record<Precision | 'sin', number>> = {};
    for (const p of pendientes) {
      const k = p.precision ?? (p.lat == null ? 'sin' : 'exacta');
      c[k] = (c[k] ?? 0) + 1;
    }
    return c;
  }, [pendientes]);

  return (
    <div className="pagina">
      <header className="barra">
        <Link to={`/ruta/${rutaId}`} className="boton-icono" aria-label="Volver">
          ←
        </Link>
        <div className="barra-titulo">
          <h1>Organizar ruta</h1>
          <span className="pequeno">{ruta?.nombre}</span>
        </div>
      </header>

      <main className="contenido">
        {paso === 'origen' && (
          <>
            <section className="tarjeta">
              <h2>¿Desde dónde sales?</h2>
              <button className="boton boton-primario boton-grande" onClick={usarGps} disabled={buscandoGps}>
                {buscandoGps ? 'Buscando tu ubicación…' : '📍 Usar mi ubicación actual'}
              </button>
              <button className="boton" onClick={() => setEligiendoEnMapa((v) => !v)}>
                🗺 {eligiendoEnMapa ? 'Ocultar mapa' : 'Elegir el punto en el mapa'}
              </button>
              {error && <p className="error">{error}</p>}
              {eligiendoEnMapa && (
                <>
                  <p className="pequeno secundario">Toca el mapa en el lugar desde donde sales.</p>
                  <Mapa
                    className="mapa-mediano"
                    marcadores={marcadores}
                    origen={origen}
                    alTocarMapa={setOrigen}
                    encuadre="inicio"
                  />
                </>
              )}
              {origen && (
                <p className="exito">
                  ✓ Punto de partida listo ({origen.lat.toFixed(5)}, {origen.lng.toFixed(5)})
                </p>
              )}
            </section>

            <section className="tarjeta">
              <h2>Opciones</h2>
              <label className="casilla">
                <input type="checkbox" checked={zonas} onChange={(e) => setRespetarZonas(e.target.checked)} />
                Terminar cada zona antes de pasar a la siguiente
              </label>
              {automaticas > 0 && (
                <label className="casilla">
                  <input type="checkbox" checked={rebuscar} onChange={(e) => setRebuscar(e.target.checked)} />
                  Volver a buscar las {automaticas} que ubicó la app (no toca las que corregiste)
                </label>
              )}
              <p className="pequeno secundario">
                Se ordenan las {pendientes.length} paradas pendientes; las ya atendidas quedan arriba.
                {sinUbicar > 0 &&
                  ` Primero se buscarán ${sinUbicar} dirección(es) en el mapa (≈ ${Math.ceil((sinUbicar * 3.5) / 60)} min la primera vez; luego se recuerdan).`}
              </p>
              <button className="boton boton-primario boton-grande" disabled={!origen || !pendientes.length} onClick={calcular}>
                🧭 Calcular la mejor ruta
              </button>
              {!pendientes.length && paradas && <p className="secundario">No hay paradas pendientes.</p>}
            </section>
          </>
        )}

        {paso === 'ubicando' && (
          <section className="tarjeta">
            <h2>Ubicando direcciones en el mapa…</h2>
            {progreso && (
              <>
                <div className="progreso">
                  <div style={{ width: `${progreso.total ? (progreso.hechas / progreso.total) * 100 : 100}%` }} />
                </div>
                <p>
                  {progreso.hechas} de {progreso.total}
                  {progreso.desdeMemoria > 0 && <span className="secundario"> · {progreso.desdeMemoria} ya conocidas</span>}
                </p>
                {progreso.actual && <p className="pequeno secundario">{progreso.actual}</p>}
              </>
            )}
            <p className="pequeno secundario">
              Se usa OpenStreetMap (gratis): una consulta por segundo. No cierres esta pantalla.
            </p>
            <button className="boton" onClick={() => cancelador.current?.abort()}>
              Cancelar
            </button>
          </section>
        )}

        {paso === 'resultado' && propuesta && (
          <>
            <section className="tarjeta">
              <h2>Ruta propuesta</h2>
              <div className="resumen">
                <div>
                  <strong>{pendientes.length}</strong>
                  <span>paradas</span>
                </div>
                <div>
                  <strong>≈ {propuesta.kmDespues.toFixed(1)}</strong>
                  <span>km</span>
                </div>
                <div>
                  <strong>
                    {propuesta.kmAntes > 0 ? `${Math.max(0, Math.round((1 - propuesta.kmDespues / propuesta.kmAntes) * 100))}%` : '—'}
                  </strong>
                  <span>menos que antes</span>
                </div>
              </div>
              <ul className="precisiones">
                {(Object.entries(conteoPrecision) as [Precision | 'sin', number][]).map(([k, n]) => (
                  <li key={k} className={k === 'zona' || k === 'no_encontrada' || k === 'sin' ? 'aviso' : ''}>
                    {n} · {k === 'sin' ? 'Sin ubicar' : PRECISIONES[k].etiqueta}
                    {k !== 'sin' && <span className="pequeno secundario"> — {PRECISIONES[k].detalle}</span>}
                  </li>
                ))}
              </ul>
              {error && <p className="error">{error}</p>}
              <p className="pequeno secundario">
                Las ubicaciones aproximadas (borde punteado) se pueden corregir en el mapa de la ruta, arrastrándolas o buscando otra dirección, o
                con “Estoy en la puerta” al entregar.
              </p>
            </section>
            <Mapa className="mapa-mediano" marcadores={marcadores} origen={origen} linea={linea} encuadre="resultado" />
            <button className="boton boton-primario boton-grande" onClick={aplicar}>
              ✓ Usar este orden
            </button>
            <button className="boton" onClick={() => setPaso('origen')}>
              Volver
            </button>
          </>
        )}
      </main>
    </div>
  );
}
