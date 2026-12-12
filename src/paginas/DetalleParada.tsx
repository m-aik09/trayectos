import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  agregarEvidencia,
  borrarEvidencia,
  cambiarEstado,
  db,
  guardarUbicacion,
  type EstadoParada,
  type Evidencia,
} from '../db';
import ConfirmarDireccion from '../componentes/ConfirmarDireccion';
import Contacto from '../componentes/Contacto';
import EditarParada from '../componentes/EditarParada';
import { ESTADOS, MOTIVOS, ORDEN_ESTADOS, siguientePendiente } from '../lib/estados';
import { PRECISIONES } from '../lib/geocodificar';
import { obtenerUbicacionActual } from '../lib/ubicacionActual';
import { pedirAlmacenamientoPersistente, procesarFoto, ubicacionRapida } from '../lib/imagen';
import { useUrlBlob } from '../lib/useUrlBlob';

export default function DetalleParada() {
  const params = useParams();
  // La clave reinicia el estado local (nota, visor…) al pasar a otra parada.
  return <Detalle key={params.paradaId} rutaId={Number(params.id)} paradaId={Number(params.paradaId)} />;
}

function Detalle({ rutaId, paradaId }: { rutaId: number; paradaId: number }) {
  const navegar = useNavigate();

  const parada = useLiveQuery(async () => (await db.paradas.get(paradaId)) ?? null, [paradaId]);
  const resumenRuta = useLiveQuery(
    () =>
      db.paradas
        .where('rutaId')
        .equals(rutaId)
        .toArray((ps) => ps.map(({ id, orden, estado }) => ({ id, orden, estado }))),
    [rutaId],
  );
  const evidencias = useLiveQuery(() => db.evidencias.where('paradaId').equals(paradaId).sortBy('tomadaEn'), [paradaId]);

  const [nota, setNota] = useState<string | null>(null);
  const [procesando, setProcesando] = useState(0);
  const [error, setError] = useState('');
  const [visor, setVisor] = useState<Evidencia | null>(null);
  const [avisoUbicacion, setAvisoUbicacion] = useState('');
  const [editando, setEditando] = useState(false);
  const camara = useRef<HTMLInputElement>(null);
  const galeria = useRef<HTMLInputElement>(null);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  function escribirNota(texto: string) {
    setNota(texto);
    // Se guarda en cada cambio: así no se pierde nada si se cambia de pantalla de golpe.
    db.paradas.update(paradaId, { nota: texto || undefined });
  }

  if (parada === null) {
    return (
      <div className="pagina">
        <main className="contenido">
          <p className="vacio">Esta parada no existe.</p>
          <Link to={`/ruta/${rutaId}`} className="boton">
            Volver a la ruta
          </Link>
        </main>
      </div>
    );
  }
  if (!parada) return null;

  const total = resumenRuta?.length ?? 0;
  const posicion = (resumenRuta?.filter((p) => p.orden < parada.orden).length ?? 0) + 1;
  const siguiente = resumenRuta ? siguientePendiente(resumenRuta, parada.orden) : undefined;
  const motivos = parada.estado === 'no_entregado' || parada.estado === 'reprogramado' ? MOTIVOS[parada.estado] : null;

  async function elegirEstado(estado: EstadoParada) {
    if (!parada) return;
    await cambiarEstado(parada.id, estado, estado === parada.estado ? parada.motivo : undefined);
  }

  async function guardarAqui() {
    if (!parada) return;
    setAvisoUbicacion('Obteniendo tu ubicación…');
    try {
      const punto = await obtenerUbicacionActual();
      await guardarUbicacion(parada, punto, 'gps');
      setAvisoUbicacion('✓ Ubicación guardada: la próxima vez Waze te traerá a este punto exacto.');
    } catch (e) {
      setAvisoUbicacion(e instanceof Error ? e.message : String(e));
    }
  }

  async function agregarFotos(archivos: FileList | null, desdeCamara: boolean) {
    if (!parada || !archivos?.length) return;
    setError('');
    const lista = [...archivos];
    setProcesando((n) => n + lista.length);
    pedirAlmacenamientoPersistente();
    const ubicacion = await ubicacionRapida();
    // Una foto tomada en el momento se toma en la puerta: sirve para afinar la ubicación del cliente
    // (salvo que ya se haya corregido a mano, guardado con GPS o la haya enviado el cliente).
    const fija = parada.precision === 'manual' || parada.precision === 'gps' || parada.precision === 'cliente';
    if (desdeCamara && ubicacion && !fija) {
      await guardarUbicacion(parada, ubicacion, 'gps');
    }
    for (const archivo of lista) {
      try {
        const tomadaEn = Date.now();
        const { foto, miniatura } = await procesarFoto(archivo, parada.nombre, tomadaEn, ubicacion);
        await agregarEvidencia({
          paradaId: parada.id,
          rutaId: parada.rutaId,
          foto,
          miniatura,
          tomadaEn,
          lat: ubicacion?.lat,
          lng: ubicacion?.lng,
        });
      } catch (e) {
        setError(`No se pudo guardar una foto: ${e instanceof Error ? e.message : String(e)}`);
      } finally {
        setProcesando((n) => n - 1);
      }
    }
  }

  return (
    <div className="pagina">
      <header className="barra">
        <Link to={`/ruta/${rutaId}`} className="boton-icono" aria-label="Volver a la ruta">
          ←
        </Link>
        <div className="barra-titulo">
          <h1>{parada.nombre || '(sin nombre)'}</h1>
          <span className="pequeno">
            Parada {posicion} de {total} · {parada.zona}
          </span>
        </div>
      </header>

      <main className="contenido">
        <section className={`tarjeta parada estado-${parada.estado}`}>
          <div className="parada-cabecera">
            <span className={parada.sobres > 1 ? 'insignia insignia-fuerte insignia-grande' : 'insignia insignia-grande'}>
              ✉ {parada.sobres} {parada.sobres === 1 ? 'sobre' : 'sobres'}
            </span>
            {parada.documento && <span className="pequeno secundario">C.C. {parada.documento}</span>}
            {!editando && (
              <button className="boton boton-pequeno boton-editar" onClick={() => setEditando(true)}>
                ✏️ Editar
              </button>
            )}
          </div>
          {editando ? <EditarParada parada={parada} alTerminar={() => setEditando(false)} /> : <Contacto parada={parada} />}
          <div className="ubicacion-parada">
            <span className="pequeno secundario">
              Ubicación en el mapa:{' '}
              {parada.precision ? (
                <strong title={PRECISIONES[parada.precision].detalle}>{PRECISIONES[parada.precision].etiqueta}</strong>
              ) : (
                'aún sin buscar'
              )}
            </span>
            <button className="boton boton-pequeno" onClick={guardarAqui}>
              📍 Estoy en la puerta
            </button>
          </div>
          {avisoUbicacion && <p className="pequeno secundario">{avisoUbicacion}</p>}
        </section>

        <ConfirmarDireccion parada={parada} />

        <section className="tarjeta">
          <h2>Estado de la entrega</h2>
          <div className="estados">
            {ORDEN_ESTADOS.map((e) => (
              <button
                key={e}
                className={`boton boton-estado boton-${e}${parada.estado === e ? ' activo' : ''}`}
                aria-pressed={parada.estado === e}
                onClick={() => elegirEstado(e)}
              >
                {ESTADOS[e].icono} {ESTADOS[e].etiqueta}
              </button>
            ))}
          </div>
          {motivos && (
            <div className="motivos">
              <span className="pequeno secundario">Motivo:</span>
              {motivos.map((m) => (
                <button
                  key={m}
                  className={`chip${parada.motivo === m ? ' activo' : ''}`}
                  aria-pressed={parada.motivo === m}
                  onClick={() => cambiarEstado(parada.id, parada.estado, m)}
                >
                  {m}
                </button>
              ))}
            </div>
          )}
          {parada.estado === 'entregado' && !evidencias?.length && (
            <p className="aviso">Marcado como entregado sin foto de evidencia.</p>
          )}
          {parada.actualizadoEn && parada.estado !== 'pendiente' && (
            <p className="pequeno secundario">
              Registrado el{' '}
              {new Date(parada.actualizadoEn).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' })}
            </p>
          )}
        </section>

        <section className="tarjeta">
          <h2>Fotos de evidencia</h2>
          <div className="botones-foto">
            <button className="boton boton-primario" onClick={() => camara.current?.click()}>
              📷 Tomar foto
            </button>
            <button className="boton" onClick={() => galeria.current?.click()}>
              🖼 Desde galería
            </button>
          </div>
          <input
            ref={camara}
            type="file"
            accept="image/*"
            capture="environment"
            hidden
            onChange={(e) => {
              agregarFotos(e.target.files, true);
              e.target.value = '';
            }}
          />
          <input
            ref={galeria}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(e) => {
              agregarFotos(e.target.files, false);
              e.target.value = '';
            }}
          />
          {procesando > 0 && <p className="secundario">Guardando {procesando} foto(s)…</p>}
          {error && <p className="error">{error}</p>}
          {evidencias && evidencias.length > 0 ? (
            <div className="galeria">
              {evidencias.map((ev) => (
                <Miniatura key={ev.id} evidencia={ev} onAbrir={() => setVisor(ev)} />
              ))}
            </div>
          ) : (
            <p className="pequeno secundario">Aún no hay fotos.</p>
          )}
        </section>

        <section className="tarjeta">
          <h2>Nota</h2>
          <textarea
            className="nota"
            rows={3}
            placeholder="Ej.: dejado en portería, recibió el vigilante Juan…"
            value={nota ?? parada.nota ?? ''}
            onChange={(e) => escribirNota(e.target.value)}
          />
        </section>

        {siguiente ? (
          <button
            className="boton boton-primario boton-grande"
            onClick={() => navegar(`/ruta/${rutaId}/parada/${siguiente.id}`, { replace: true })}
          >
            Siguiente pendiente ›
          </button>
        ) : (
          resumenRuta && (
            <Link to={`/ruta/${rutaId}`} className="boton boton-grande">
              🎉 No quedan paradas pendientes — volver a la ruta
            </Link>
          )
        )}
      </main>

      {visor && <Visor evidencia={visor} onCerrar={() => setVisor(null)} />}
    </div>
  );
}

function Miniatura({ evidencia, onAbrir }: { evidencia: Evidencia; onAbrir: () => void }) {
  const url = useUrlBlob(evidencia.miniatura);
  return (
    <button className="miniatura" onClick={onAbrir} aria-label="Ver foto">
      {url && <img src={url} alt="" />}
      <span>{new Date(evidencia.tomadaEn).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' })}</span>
    </button>
  );
}

function Visor({ evidencia, onCerrar }: { evidencia: Evidencia; onCerrar: () => void }) {
  const url = useUrlBlob(evidencia.foto);
  const [confirmar, setConfirmar] = useState(false);
  return (
    <div className="visor" role="dialog" aria-modal="true" onClick={onCerrar}>
      {url && <img src={url} alt="Foto de evidencia" onClick={(e) => e.stopPropagation()} />}
      <div className="visor-acciones" onClick={(e) => e.stopPropagation()}>
        {confirmar ? (
          <>
            <button className="boton boton-peligro" onClick={() => borrarEvidencia(evidencia).then(onCerrar)}>
              Sí, borrar foto
            </button>
            <button className="boton" onClick={() => setConfirmar(false)}>
              No
            </button>
          </>
        ) : (
          <>
            <button className="boton" onClick={() => setConfirmar(true)}>
              🗑 Borrar
            </button>
            <button className="boton boton-primario" onClick={onCerrar}>
              Cerrar
            </button>
          </>
        )}
      </div>
    </div>
  );
}
