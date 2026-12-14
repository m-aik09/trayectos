import { useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { db, type Parada } from '../db';
import { hojaDesdeFilas, leerArchivos, type HojaLeida } from '../lib/archivo';
import { extraerFilasDeImagen, filasIAaTabla, leerConfigIA, PROVEEDORES, type FilaIA } from '../lib/ia';
import { CAMPOS, detectarFilaEncabezados, mapeoVacio, proponerMapeo, type Campo, type Mapeo } from '../lib/columnas';
import { agruparParadas, leerFilas } from '../lib/agrupar';
import { extraerNucleo } from '../lib/direccion';
import { esCelular, formatearTelefono } from '../lib/telefono';

interface Preparacion {
  hojaIdx: number;
  filaEnc: number;
  mapeo: Mapeo;
}

/** Elige la hoja con encabezados reconocibles y más filas, y propone el mapeo de columnas. */
function preparar(hojas: HojaLeida[], hojaIdx?: number): Preparacion {
  const candidatas = hojas.map((h, i) => ({ i, enc: detectarFilaEncabezados(h.filas), n: h.filas.length }));
  const elegida =
    hojaIdx != null
      ? candidatas[hojaIdx]
      : [...candidatas].sort((a, b) => Number(b.enc >= 0) - Number(a.enc >= 0) || b.n - a.n)[0];
  const hoja = hojas[elegida.i];
  const mapeo = elegida.enc >= 0 ? proponerMapeo(hoja.filas[elegida.enc]) : mapeoVacio();

  // Caso frecuente: una columna sin título justo a la derecha de "Ciudad" con el municipio
  // o corregimiento detallado (p. ej. "SAN ANTONIO DEL PRADO"). Se propone como zona.
  if (elegida.enc >= 0 && mapeo.zona === -1 && mapeo.ciudad >= 0) {
    const col = mapeo.ciudad + 1;
    const sinTitulo = !String(hoja.filas[elegida.enc][col] ?? '').trim();
    const datos = hoja.filas.slice(elegida.enc + 1).filter((f) => f.some((c) => String(c).trim()));
    const llenas = datos.filter((f) => String(f[col] ?? '').trim()).length;
    const usada = Object.values(mapeo).includes(col);
    if (sinTitulo && !usada && datos.length > 0 && llenas / datos.length > 0.8) mapeo.zona = col;
  }
  return { hojaIdx: elegida.i, filaEnc: elegida.enc, mapeo };
}

export default function Importar() {
  const navegar = useNavigate();
  const [archivo, setArchivo] = useState<string>('');
  const [hojas, setHojas] = useState<HojaLeida[]>([]);
  const [prep, setPrep] = useState<Preparacion | null>(null);
  const [ignorarOcultas, setIgnorarOcultas] = useState(true);
  const [nombreRuta, setNombreRuta] = useState('');
  const [error, setError] = useState('');
  const [cargando, setCargando] = useState(false);
  // Fotos o PDF escaneado: se leen con IA.
  const [imagenes, setImagenes] = useState<{ lista: Blob[]; origen: 'foto' | 'pdf-escaneado' } | null>(null);
  const [progresoIA, setProgresoIA] = useState<{ hechas: number; total: number; aviso?: string } | null>(null);
  const [leidoConIA, setLeidoConIA] = useState(false);
  const cancelarIA = useRef<AbortController | null>(null);
  const configIA = leerConfigIA();

  function mostrarTabla(leidas: HojaLeida[]) {
    if (!leidas.length || leidas.every((h) => h.filas.length === 0)) throw new Error('El archivo está vacío');
    setHojas(leidas);
    setPrep(preparar(leidas));
  }

  async function alElegirArchivos(lista: FileList | null) {
    const archivos = [...(lista ?? [])];
    if (!archivos.length) return;
    setError('');
    setCargando(true);
    setHojas([]);
    setPrep(null);
    setImagenes(null);
    setLeidoConIA(false);
    try {
      const nombre = archivos.length > 1 ? `${archivos.length} fotos` : archivos[0].name;
      setArchivo(nombre);
      const fecha = new Date().toLocaleDateString('es-CO', { day: '2-digit', month: 'short' });
      setNombreRuta(`Ruta ${fecha} · ${nombre.replace(/\.[^.]+$/, '')}`);
      const lectura = await leerArchivos(archivos);
      if (lectura.tipo === 'tabla') mostrarTabla(lectura.hojas);
      else setImagenes({ lista: lectura.imagenes, origen: lectura.origen });
    } catch (e) {
      setError(
        `No se pudo leer el archivo: ${e instanceof Error ? e.message : String(e)}. ` +
          'Se admiten Excel (.xlsx, .xls), CSV, PDF y fotos.',
      );
    } finally {
      setCargando(false);
    }
  }

  async function leerConIA() {
    if (!imagenes || !configIA) return;
    setError('');
    const control = new AbortController();
    cancelarIA.current = control;
    const filas: FilaIA[] = [];
    try {
      for (let i = 0; i < imagenes.lista.length; i++) {
        const total = imagenes.lista.length;
        setProgresoIA({ hechas: i, total });
        filas.push(
          ...(await extraerFilasDeImagen(configIA, imagenes.lista[i], control.signal, (aviso) =>
            setProgresoIA({ hechas: i, total, aviso }),
          )),
        );
      }
      if (!filas.length) throw new Error('La IA no encontró filas con nombre o dirección en las imágenes');
      mostrarTabla([hojaDesdeFilas('Leído con IA', filasIAaTabla(filas))]);
      setLeidoConIA(true);
    } catch (e) {
      if (!control.signal.aborted) setError(e instanceof Error ? e.message : String(e));
    } finally {
      setProgresoIA(null);
    }
  }

  const hoja = prep ? hojas[prep.hojaIdx] : null;

  const resultado = useMemo(() => {
    if (!hoja || !prep) return null;
    const inicio = prep.filaEnc + 1;
    const datos: unknown[][] = [];
    const numeros: number[] = [];
    let ocultasOmitidas = 0;
    for (let i = inicio; i < hoja.filas.length; i++) {
      if (ignorarOcultas && hoja.ocultas[i]) {
        if (hoja.filas[i].some((c) => String(c).trim())) ocultasOmitidas++;
        continue;
      }
      datos.push(hoja.filas[i]);
      numeros.push(hoja.numerosFila[i]);
    }
    const filas = leerFilas(datos, prep.mapeo, 0, numeros);
    const paradas = agruparParadas(filas);
    return {
      filas,
      paradas,
      ocultasOmitidas,
      totalOcultas: hoja.ocultas.filter(Boolean).length,
      sobres: paradas.reduce((s, p) => s + p.sobres, 0),
      repetidos: paradas.filter((p) => p.sobres > 1).length,
      sinDireccion: paradas.filter((p) => !p.direccion).length,
      noReconocidas: paradas.filter((p) => p.direccion && !extraerNucleo(p.direccion)).length,
      sinCelular: prep.mapeo.telefono >= 0 ? paradas.filter((p) => !p.telefonos.some(esCelular)).length : 0,
    };
  }, [hoja, prep, ignorarOcultas]);

  const faltan = prep ? CAMPOS.filter((c) => c.obligatorio && prep.mapeo[c.campo] < 0) : [];

  function cambiarCampo(campo: Campo, col: number) {
    if (!prep) return;
    const mapeo = { ...prep.mapeo };
    // Una columna solo puede usarse para un campo.
    for (const c of Object.keys(mapeo) as Campo[]) if (mapeo[c] === col && col >= 0) mapeo[c] = -1;
    mapeo[campo] = col;
    setPrep({ ...prep, mapeo });
  }

  async function guardar() {
    if (!resultado || !archivo || faltan.length || !resultado.paradas.length) return;
    setCargando(true);
    try {
      const rutaId = await db.transaction('rw', db.rutas, db.paradas, async () => {
        const id = await db.rutas.add({
          nombre: nombreRuta.trim() || archivo,
          creadaEn: Date.now(),
          archivo,
          totalParadas: resultado.paradas.length,
          totalSobres: resultado.sobres,
        });
        const paradas: Omit<Parada, 'id'>[] = resultado.paradas.map((p, orden) => ({
          rutaId: id,
          orden,
          nombre: p.nombre,
          direccion: p.direccion,
          direccionesAlternas: p.direccionesAlternas,
          telefonos: p.telefonos,
          ciudad: p.ciudad,
          zona: p.zona,
          documento: p.documento,
          sobres: p.sobres,
          filas: p.filas,
          consultaWaze: p.consultaWaze,
          estado: 'pendiente',
        }));
        await db.paradas.bulkAdd(paradas as Parada[]);
        return id;
      });
      navegar(`/ruta/${rutaId}`, { replace: true });
    } catch (e) {
      setError(`No se pudo guardar la ruta: ${e instanceof Error ? e.message : String(e)}`);
      setCargando(false);
    }
  }

  const encabezados = hoja && prep ? (prep.filaEnc >= 0 ? hoja.filas[prep.filaEnc] : []) : [];
  const ejemplo = hoja && prep ? hoja.filas.slice(prep.filaEnc + 1).find((f) => f.some((c) => String(c).trim())) ?? [] : [];

  return (
    <div className="pagina">
      <header className="barra">
        <Link to="/" className="boton-icono" aria-label="Volver">
          ←
        </Link>
        <h1>Nueva ruta</h1>
      </header>

      <main className="contenido">
        <section className="tarjeta">
          <h2>1. Archivo</h2>
          <label className="boton boton-primario boton-grande selector-archivo">
            {archivo ? `📄 ${archivo}` : 'Elegir Excel, CSV, PDF o fotos'}
            <input
              type="file"
              accept=".xlsx,.xls,.xlsm,.ods,.csv,.txt,.pdf,application/pdf,image/*"
              multiple
              onChange={(e) => {
                alElegirArchivos(e.target.files);
                e.target.value = '';
              }}
              hidden
            />
          </label>
          {!archivo && (
            <p className="pequeno secundario">
              Excel, CSV y PDF con texto se leen en el celular, sin internet. Las fotos y los PDF escaneados se leen
              con IA. Puedes elegir varias fotos a la vez (una por página).
            </p>
          )}
          {cargando && <p className="secundario">Leyendo…</p>}
          {error && <p className="error">{error}</p>}

          {imagenes && !leidoConIA && (
            <div className="bloque-ia">
              <p>
                {imagenes.origen === 'pdf-escaneado'
                  ? `El PDF es escaneado (${imagenes.lista.length} página(s)): hay que leerlo con IA.`
                  : `${imagenes.lista.length} foto(s) para leer con IA.`}
              </p>
              {configIA ? (
                <>
                  <p className="pequeno secundario">
                    Se enviarán a {PROVEEDORES[configIA.proveedor].nombre} ({configIA.modelo}).{' '}
                    {PROVEEDORES[configIA.proveedor].privacidad}
                  </p>
                  {progresoIA ? (
                    <>
                      <div className="progreso">
                        <div style={{ width: `${(progresoIA.hechas / progresoIA.total) * 100}%` }} />
                      </div>
                      <p className="secundario">
                        Leyendo imagen {progresoIA.hechas + 1} de {progresoIA.total}…
                      </p>
                      {progresoIA.aviso && <p className="pequeno secundario">{progresoIA.aviso}</p>}
                      <button className="boton" onClick={() => cancelarIA.current?.abort()}>
                        Cancelar
                      </button>
                    </>
                  ) : (
                    <button className="boton boton-primario boton-grande" onClick={leerConIA}>
                      ✨ Leer con IA
                    </button>
                  )}
                </>
              ) : (
                <p className="aviso">
                  Primero configura la IA gratuita (Groq o Gemini) en <Link to="/ajustes">Ajustes</Link>.
                </p>
              )}
            </div>
          )}
          {leidoConIA && (
            <p className="aviso">
              Leído con IA: revisa nombres, direcciones y teléfonos en la vista previa. La IA puede confundir letras o
              números. Después puedes corregir cualquier dato en el detalle del cliente (✏️ Editar).
            </p>
          )}
          {hojas.length > 1 && prep && (
            <label className="campo">
              Hoja
              <select value={prep.hojaIdx} onChange={(e) => setPrep(preparar(hojas, Number(e.target.value)))}>
                {hojas.map((h, i) => (
                  <option key={h.nombre} value={i}>
                    {h.nombre} ({h.filas.length} filas)
                  </option>
                ))}
              </select>
            </label>
          )}
        </section>

        {hoja && prep && (
          <section className="tarjeta">
            <h2>2. Columnas</h2>
            {prep.filaEnc < 0 && (
              <p className="aviso">No encontré encabezados. Elige a mano qué columna es cada dato.</p>
            )}
            {CAMPOS.map(({ campo, etiqueta, obligatorio }) => (
              <label key={campo} className="campo">
                <span>
                  {etiqueta}
                  {obligatorio && <span className="obligatorio"> *</span>}
                </span>
                <select value={prep.mapeo[campo]} onChange={(e) => cambiarCampo(campo, Number(e.target.value))}>
                  <option value={-1}>— No usar —</option>
                  {hoja.letras.map((letra, i) => {
                    const titulo = String(encabezados[i] ?? '').trim();
                    const muestra = String(ejemplo[i] ?? '').trim().slice(0, 28);
                    return (
                      <option key={letra} value={i}>
                        {letra} · {titulo || '(sin título)'}
                        {muestra ? ` — ej.: ${muestra}` : ''}
                      </option>
                    );
                  })}
                </select>
              </label>
            ))}
            {prep.mapeo.zona < 0 && (
              <p className="secundario pequeno">Sin columna de zona, las paradas se agrupan por ciudad.</p>
            )}
            {resultado && resultado.totalOcultas > 0 && (
              <label className="casilla">
                <input type="checkbox" checked={ignorarOcultas} onChange={(e) => setIgnorarOcultas(e.target.checked)} />
                Ignorar filas ocultas por filtros del Excel ({resultado.totalOcultas})
              </label>
            )}
          </section>
        )}

        {resultado && (
          <section className="tarjeta">
            <h2>3. Revisión</h2>
            {faltan.length > 0 ? (
              <p className="error">Falta elegir: {faltan.map((c) => c.etiqueta).join(', ')}.</p>
            ) : (
              <>
                <div className="resumen">
                  <div>
                    <strong>{resultado.filas.length}</strong>
                    <span>filas</span>
                  </div>
                  <div>
                    <strong>{resultado.paradas.length}</strong>
                    <span>paradas</span>
                  </div>
                  <div>
                    <strong>{resultado.sobres}</strong>
                    <span>sobres</span>
                  </div>
                </div>
                {resultado.repetidos > 0 && (
                  <p className="secundario">
                    {resultado.repetidos} cliente(s) con más de un sobre (aparecen repetidos en el archivo).
                  </p>
                )}
                {resultado.ocultasOmitidas > 0 && (
                  <p className="secundario">Se omitieron {resultado.ocultasOmitidas} filas ocultas.</p>
                )}
                {resultado.sinDireccion > 0 && (
                  <p className="aviso">{resultado.sinDireccion} parada(s) sin dirección.</p>
                )}
                {resultado.noReconocidas > 0 && (
                  <p className="aviso">
                    {resultado.noReconocidas} dirección(es) con formato poco común: Waze las buscará con el texto
                    completo. Están marcadas con ⚠.
                  </p>
                )}
                {resultado.sinCelular > 0 && (
                  <p className="aviso">
                    {resultado.sinCelular} parada(s) sin celular válido (sin WhatsApp): revisa su teléfono, marcado con
                    📵. Puedes corregirlo después con ✏️ Editar.
                  </p>
                )}

                <ul className="vista-previa">
                  {resultado.paradas.map((p, i) => (
                    <li key={p.clave}>
                      <span className="num">{i + 1}</span>
                      <div>
                        <strong>{p.nombre || '(sin nombre)'}</strong>
                        {p.sobres > 1 && <span className="insignia insignia-fuerte">{p.sobres} sobres</span>}
                        <div className="pequeno">
                          {p.direccion && !extraerNucleo(p.direccion) && '⚠ '}
                          {p.direccion || '(sin dirección)'}
                        </div>
                        <div className="pequeno secundario">
                          {p.zona}
                          {p.zona !== p.ciudad && p.ciudad ? ` · ${p.ciudad}` : ''} · fila {p.filas.join(', ')}
                        </div>
                        {prep && prep.mapeo.telefono >= 0 && (
                          <div className="pequeno secundario">
                            {!p.telefonos.some(esCelular) && '📵 '}
                            {p.telefonos.length ? p.telefonos.map(formatearTelefono).join(' / ') : '(sin teléfono)'}
                            {p.documento ? ` · C.C. ${p.documento}` : ''}
                          </div>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>

                <label className="campo">
                  Nombre de la ruta
                  <input value={nombreRuta} onChange={(e) => setNombreRuta(e.target.value)} />
                </label>
                <button
                  className="boton boton-primario boton-grande"
                  disabled={cargando || !resultado.paradas.length}
                  onClick={guardar}
                >
                  Crear ruta con {resultado.paradas.length} paradas
                </button>
              </>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
