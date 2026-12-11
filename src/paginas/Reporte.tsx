import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import {
  compartirArchivo,
  compartirTexto,
  descargar,
  puedeCompartirArchivo,
  puedeCompartirTexto,
  tamanoLegible,
} from '../lib/compartir';
import { reducirFoto } from '../lib/imagen';
import { excelReporte, nombreArchivo, resumenReporte, textoResumen } from '../lib/reporte';
import type { FotoPdf } from '../lib/reportePdf';

const TIPO_PDF = 'application/pdf';
const TIPO_EXCEL = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Lado mayor de las fotos dentro del PDF y peso aproximado de cada una. */
const CALIDADES = {
  normal: { lado: 1100, kb: 140, etiqueta: 'Buena calidad' },
  liviana: { lado: 650, kb: 55, etiqueta: 'Liviano (para WhatsApp)' },
} as const;
type Calidad = keyof typeof CALIDADES;

interface Generado {
  datos: Blob;
  nombre: string;
}

export default function Reporte() {
  const rutaId = Number(useParams().id);
  const ruta = useLiveQuery(async () => (await db.rutas.get(rutaId)) ?? null, [rutaId]);
  const paradas = useLiveQuery(
    () => db.paradas.where('[rutaId+orden]').between([rutaId, -Infinity], [rutaId, Infinity]).toArray(),
    [rutaId],
  );

  const [copiado, setCopiado] = useState(false);
  const [incluirFotos, setIncluirFotos] = useState(true);
  const [calidad, setCalidad] = useState<Calidad>('normal');
  const [soloAtendidas, setSoloAtendidas] = useState(false);
  const [progreso, setProgreso] = useState<string | null>(null);
  const [pdf, setPdf] = useState<Generado | null>(null);
  const [error, setError] = useState('');

  // Si cambian las opciones o los datos, el PDF ya creado deja de valer.
  useEffect(() => setPdf(null), [incluirFotos, calidad, soloAtendidas, paradas]);

  const resumen = useMemo(() => resumenReporte(paradas ?? []), [paradas]);
  const texto = useMemo(() => (ruta && paradas ? textoResumen(ruta, paradas, Date.now()) : ''), [ruta, paradas]);
  const fotosIncluidas = useMemo(
    () =>
      (paradas ?? [])
        .filter((p) => !soloAtendidas || p.estado !== 'pendiente')
        .reduce((s, p) => s + (p.fotos ?? 0), 0),
    [paradas, soloAtendidas],
  );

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

  const listo = !!ruta && !!paradas;
  const titulo = `Reporte de ruta: ${ruta?.nombre ?? ''}`;
  const pesoEstimado = 40 * 1024 + (incluirFotos ? fotosIncluidas * CALIDADES[calidad].kb * 1024 : 0);

  async function copiar() {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2500);
    } catch {
      setError('No se pudo copiar. Mantén presionado el texto para copiarlo.');
    }
  }

  async function compartirResumen() {
    setError('');
    try {
      await compartirTexto(texto, titulo);
    } catch (e) {
      setError(`No se pudo compartir: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  async function excel(compartir: boolean) {
    if (!ruta || !paradas) return;
    setError('');
    const generadoEn = Date.now();
    const datos = excelReporte(ruta, paradas, generadoEn);
    const nombre = nombreArchivo(ruta, generadoEn, 'xlsx');
    if (compartir) await compartirArchivo(datos, nombre, titulo);
    else descargar(datos, nombre);
  }

  async function crearPdf() {
    if (!ruta || !paradas) return;
    setError('');
    setPdf(null);
    const generadoEn = Date.now();
    try {
      setProgreso('Preparando…');
      const [{ crearPdfReporte }, evidencias] = await Promise.all([
        import('../lib/reportePdf'),
        incluirFotos ? db.evidencias.where('rutaId').equals(rutaId).sortBy('tomadaEn') : Promise.resolve([]),
      ]);
      const incluidas = new Set(paradas.filter((p) => !soloAtendidas || p.estado !== 'pendiente').map((p) => p.id));
      const porReducir = evidencias.filter((e) => incluidas.has(e.paradaId));

      const fotos = new Map<number, FotoPdf[]>();
      for (let i = 0; i < porReducir.length; i++) {
        setProgreso(`Preparando fotos: ${i + 1} de ${porReducir.length}`);
        const ev = porReducir[i];
        try {
          const bytes = await reducirFoto(ev.foto, CALIDADES[calidad].lado);
          fotos.set(ev.paradaId, [...(fotos.get(ev.paradaId) ?? []), { bytes, tomadaEn: ev.tomadaEn }]);
        } catch {
          // Una foto dañada no debe impedir el reporte.
        }
      }

      setProgreso('Armando el PDF…');
      const bytes = await crearPdfReporte({ ruta, paradas, fotos, generadoEn, soloAtendidas });
      setPdf({
        datos: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: TIPO_PDF }),
        nombre: nombreArchivo(ruta, generadoEn, 'pdf'),
      });
    } catch (e) {
      setError(`No se pudo crear el PDF: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setProgreso(null);
    }
  }

  return (
    <div className="pagina">
      <header className="barra">
        <Link to={`/ruta/${rutaId}`} className="boton-icono" aria-label="Volver">
          ←
        </Link>
        <div className="barra-titulo">
          <h1>Reporte</h1>
          <span className="pequeno">{ruta?.nombre}</span>
        </div>
      </header>

      <main className="contenido">
        <section className="tarjeta">
          <div className="resumen">
            <div>
              <strong>
                {resumen.entregadas}/{resumen.paradas}
              </strong>
              <span>entregadas</span>
            </div>
            <div>
              <strong>{resumen.novedades}</strong>
              <span>novedades</span>
            </div>
            <div>
              <strong>{resumen.pendientes}</strong>
              <span>pendientes</span>
            </div>
          </div>
          <p className="pequeno secundario">
            {resumen.sobresEntregados} de {resumen.sobres} sobres entregados · {resumen.fotos} foto(s) de evidencia
          </p>
          {resumen.pendientes > 0 && listo && (
            <p className="aviso">Todavía hay {resumen.pendientes} parada(s) pendientes: el reporte las muestra como pendientes.</p>
          )}
        </section>

        <section className="tarjeta">
          <h2>💬 Resumen en texto</h2>
          <p className="pequeno secundario">Para enviarlo por WhatsApp: totales, novedades con su motivo y pendientes.</p>
          <textarea className="texto-reporte" readOnly value={texto} rows={8} aria-label="Resumen en texto" />
          <div className="botones-reporte">
            {puedeCompartirTexto() && (
              <button className="boton boton-primario" disabled={!listo} onClick={compartirResumen}>
                Compartir
              </button>
            )}
            <button className="boton" disabled={!listo} onClick={copiar}>
              {copiado ? '✓ Copiado' : 'Copiar'}
            </button>
          </div>
        </section>

        <section className="tarjeta">
          <h2>📊 Excel</h2>
          <p className="pequeno secundario">
            Una fila por parada con estado, motivo, nota, hora, fotos y ubicación, más una hoja de resumen.
          </p>
          <div className="botones-reporte">
            {puedeCompartirArchivo('reporte.xlsx', TIPO_EXCEL) && (
              <button className="boton boton-primario" disabled={!listo} onClick={() => excel(true)}>
                Compartir
              </button>
            )}
            <button className="boton" disabled={!listo} onClick={() => excel(false)}>
              Descargar
            </button>
          </div>
        </section>

        <section className="tarjeta">
          <h2>📄 PDF con fotos</h2>
          <p className="pequeno secundario">Se arma en el teléfono, sin enviar nada a internet.</p>
          <label className="casilla">
            <input type="checkbox" checked={incluirFotos} onChange={(e) => setIncluirFotos(e.target.checked)} />
            Incluir las fotos de evidencia ({fotosIncluidas})
          </label>
          {incluirFotos && fotosIncluidas > 0 && (
            <label className="campo">
              Tamaño de las fotos
              <select value={calidad} onChange={(e) => setCalidad(e.target.value as Calidad)}>
                {(Object.keys(CALIDADES) as Calidad[]).map((k) => (
                  <option key={k} value={k}>
                    {CALIDADES[k].etiqueta}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="casilla">
            <input type="checkbox" checked={soloAtendidas} onChange={(e) => setSoloAtendidas(e.target.checked)} />
            Solo paradas atendidas (sin las pendientes)
          </label>

          {!pdf && (
            <button className="boton boton-primario boton-grande" disabled={!listo || !!progreso} onClick={crearPdf}>
              {progreso ?? `Crear PDF (≈ ${tamanoLegible(pesoEstimado)})`}
            </button>
          )}
          {pdf && (
            <>
              <p className="exito">
                ✓ PDF listo · {tamanoLegible(pdf.datos.size)}
              </p>
              <div className="botones-reporte">
                {puedeCompartirArchivo(pdf.nombre, TIPO_PDF) && (
                  <button className="boton boton-primario" onClick={() => compartirArchivo(pdf.datos, pdf.nombre, titulo)}>
                    Compartir
                  </button>
                )}
                <button className="boton" onClick={() => descargar(pdf.datos, pdf.nombre)}>
                  Descargar
                </button>
              </div>
              <button className="boton boton-pequeno" onClick={() => setPdf(null)}>
                Crear otro
              </button>
            </>
          )}
        </section>

        {error && <p className="error">{error}</p>}
        <p className="pequeno secundario">
          El reporte incluye nombres, documentos y teléfonos de los clientes: compártelo solo con quien corresponda.
        </p>
      </main>
    </div>
  );
}
