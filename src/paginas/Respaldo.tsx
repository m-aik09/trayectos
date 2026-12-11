import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { compartirArchivo, descargar, puedeCompartirArchivo, tamanoLegible } from '../lib/compartir';
import { fechaHora } from '../lib/reporte';
import {
  crearRespaldo,
  leerRespaldo,
  marcarRespaldo,
  planRestauracion,
  restaurarRespaldo,
  ultimoRespaldo,
  type PlanRestauracion,
  type Respaldo as DatosRespaldo,
} from '../lib/respaldo';

interface Generado {
  datos: Blob;
  nombre: string;
}

export default function Respaldo() {
  const conteo = useLiveQuery(async () => {
    const [rutas, paradas, fotos] = await Promise.all([db.rutas.count(), db.paradas.count(), db.evidencias.count()]);
    return { rutas, paradas, fotos };
  }, []);
  const [ultimo, setUltimo] = useState(ultimoRespaldo);
  const [incluirFotos, setIncluirFotos] = useState(true);
  const [creando, setCreando] = useState(false);
  const [generado, setGenerado] = useState<Generado | null>(null);
  const [error, setError] = useState('');

  const [leido, setLeido] = useState<{ respaldo: DatosRespaldo; plan: PlanRestauracion; archivo: string } | null>(null);
  const [restaurando, setRestaurando] = useState(false);
  const [restauradas, setRestauradas] = useState<number | null>(null);

  async function crear() {
    setError('');
    setGenerado(null);
    setCreando(true);
    try {
      setGenerado(await crearRespaldo(incluirFotos));
    } catch (e) {
      setError(`No se pudo crear el respaldo: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setCreando(false);
    }
  }

  function guardado() {
    marcarRespaldo();
    setUltimo(ultimoRespaldo());
  }

  async function compartir() {
    if (!generado) return;
    if (await compartirArchivo(generado.datos, generado.nombre, 'Respaldo de Trayectos')) guardado();
  }

  function bajar() {
    if (!generado) return;
    descargar(generado.datos, generado.nombre);
    guardado();
  }

  async function elegirArchivo(archivo: File | undefined) {
    setError('');
    setLeido(null);
    setRestauradas(null);
    if (!archivo) return;
    try {
      const respaldo = leerRespaldo(await archivo.text());
      setLeido({ respaldo, plan: planRestauracion(respaldo, await db.rutas.toArray()), archivo: archivo.name });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function restaurar() {
    if (!leido) return;
    setError('');
    setRestaurando(true);
    try {
      setRestauradas(await restaurarRespaldo(leido.respaldo));
      setLeido(null);
    } catch (e) {
      setError(`No se pudo restaurar: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setRestaurando(false);
    }
  }

  return (
    <div className="pagina">
      <header className="barra">
        <Link to="/" className="boton-icono" aria-label="Volver">
          ←
        </Link>
        <h1>Respaldo</h1>
      </header>

      <main className="contenido">
        <p className="aviso">
          Las rutas y las fotos se guardan solo en este celular. Si se pierde, se daña o se borran los datos del
          navegador, se pierden. Haz un respaldo seguido y guárdalo fuera del celular (Google Drive, correo o computador).
        </p>

        <section className="tarjeta">
          <h2>💾 Guardar un respaldo</h2>
          {conteo && (
            <p className="secundario">
              {conteo.rutas} ruta(s) · {conteo.paradas} parada(s) · {conteo.fotos} foto(s)
            </p>
          )}
          <p className="pequeno secundario">
            {ultimo ? `Último respaldo: ${fechaHora(ultimo)}` : 'Todavía no has guardado ningún respaldo en este celular.'}
          </p>
          <label className="casilla">
            <input
              type="checkbox"
              checked={incluirFotos}
              onChange={(e) => {
                setIncluirFotos(e.target.checked);
                setGenerado(null);
              }}
            />
            Incluir las fotos de evidencia
          </label>
          {!generado && (
            <button className="boton boton-primario boton-grande" disabled={creando || !conteo?.rutas} onClick={crear}>
              {creando ? 'Creando respaldo…' : 'Crear respaldo'}
            </button>
          )}
          {generado && (
            <>
              <p className="exito">
                ✓ Respaldo listo · {tamanoLegible(generado.datos.size)}
              </p>
              <div className="botones-reporte">
                {puedeCompartirArchivo(generado.nombre, generado.datos.type) && (
                  <button className="boton boton-primario" onClick={compartir}>
                    Compartir
                  </button>
                )}
                <button className="boton" onClick={bajar}>
                  Descargar
                </button>
              </div>
              <p className="pequeno secundario">
                Archivo: {generado.nombre}. Si lo descargas, queda en la carpeta Descargas: súbelo a Google Drive o
                envíatelo por correo.
              </p>
            </>
          )}
          <p className="pequeno secundario">
            El archivo tiene los datos de los clientes: guárdalo en un lugar privado. No incluye tu clave de IA.
          </p>
        </section>

        <section className="tarjeta">
          <h2>📥 Restaurar un respaldo</h2>
          <p className="pequeno secundario">
            Agrega a este celular las rutas del respaldo. Las que ya estén aquí no se duplican, y no se borra nada.
          </p>
          <label className="boton selector-archivo">
            Elegir archivo de respaldo
            <input
              type="file"
              accept=".json,application/json"
              hidden
              onChange={(e) => {
                elegirArchivo(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </label>

          {leido && (
            <>
              <p>
                <strong>{leido.archivo}</strong>
                <br />
                <span className="pequeno secundario">Creado el {fechaHora(leido.respaldo.exportadoEn)}</span>
              </p>
              <ul className="precisiones">
                <li>
                  {leido.plan.nuevas.length} ruta(s) nuevas · {leido.plan.paradas} parada(s) · {leido.plan.fotos} foto(s)
                </li>
                {leido.plan.repetidas.length > 0 && (
                  <li className="secundario">{leido.plan.repetidas.length} ruta(s) ya están en este celular: se omiten.</li>
                )}
                {!leido.respaldo.incluyeFotos && <li className="aviso">Este respaldo se guardó sin fotos.</li>}
              </ul>
              <button
                className="boton boton-primario boton-grande"
                disabled={restaurando || !leido.plan.nuevas.length}
                onClick={restaurar}
              >
                {restaurando
                  ? 'Restaurando…'
                  : leido.plan.nuevas.length
                    ? `Restaurar ${leido.plan.nuevas.length} ruta(s)`
                    : 'No hay rutas nuevas para restaurar'}
              </button>
            </>
          )}
          {restauradas != null && (
            <p className="exito">
              ✓ Se restauraron {restauradas} ruta(s). <Link to="/">Ver rutas</Link>
            </p>
          )}
        </section>

        {error && <p className="error">{error}</p>}
      </main>
    </div>
  );
}
