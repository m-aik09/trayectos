import { useEffect, useState } from 'react';
import type { Parada } from '../db';
import { extraerNucleo } from '../lib/direccion';
import { direccionAUbicar } from '../lib/direccionConfirmada';
import type { Punto } from '../lib/geo';
import { buscarLugares, lugarEn, type Lugar, type LugarCercano } from '../lib/geocodificar';

const textoError = (e: unknown) =>
  e instanceof Error && !/fetch|timeout|timed out/i.test(e.message)
    ? e.message
    : 'No se pudo consultar el mapa. Revisa la señal e intenta de nuevo.';

/** Se soltó una parada encima de otra: elegir cómo cambia el orden. */
export function CambiarOrden(props: {
  numero: number;
  nombre: string;
  numeroOtra: number;
  nombreOtra: string;
  alIntercambiar: () => void;
  alPonerAntes: () => void;
  alPonerDespues: () => void;
  alMoverUbicacion: () => void;
  alCancelar: () => void;
}) {
  const { numero, numeroOtra } = props;
  return (
    <div className="hoja-inferior hoja-mover" role="dialog" aria-label="Cambiar el orden">
      <p>
        <strong>{numero}.</strong> {props.nombre} → <strong>{numeroOtra}.</strong> {props.nombreOtra}
      </p>
      <button className="boton boton-primario" onClick={props.alIntercambiar}>
        🔁 Intercambiar turnos: {numero} ↔ {numeroOtra}
      </button>
      <div className="dos-columnas">
        <button className="boton" onClick={props.alPonerAntes}>
          Visitar antes de la {numeroOtra}
        </button>
        <button className="boton" onClick={props.alPonerDespues}>
          Visitar después de la {numeroOtra}
        </button>
      </div>
      <button className="boton boton-pequeno" onClick={props.alMoverUbicacion}>
        📍 No es el orden: el cliente queda en este punto
      </button>
      <button className="boton boton-pequeno" onClick={props.alCancelar}>
        Cancelar
      </button>
    </div>
  );
}

/** Se soltó una parada en otro sitio: muestra la dirección real que hay ahí y pide confirmar. */
export function ReemplazarUbicacion(props: {
  parada: Parada;
  numero: number;
  punto: Punto;
  alReemplazar: (lugar: Lugar) => void;
  alBuscar: () => void;
  alCancelar: () => void;
}) {
  const { parada, punto } = props;
  const [intento, setIntento] = useState(0);
  /** undefined = consultando; null = no hay ninguna dirección cerca. */
  const [lugar, setLugar] = useState<LugarCercano | null | undefined>(undefined);
  const [error, setError] = useState('');

  useEffect(() => {
    const control = new AbortController();
    setLugar(undefined);
    setError('');
    lugarEn(punto, control.signal)
      .then((l) => !control.signal.aborted && setLugar(l))
      .catch((e) => !control.signal.aborted && setError(textoError(e)));
    return () => control.abort();
  }, [punto, intento]);

  return (
    <div className="hoja-inferior hoja-mover" role="dialog" aria-label="Reemplazar la ubicación">
      <p>
        <strong>{props.numero}.</strong> {parada.nombre}
      </p>
      <p className="pequeno secundario">Dirección del cliente: {direccionAUbicar(parada) || 'sin dirección'}</p>
      {error ? (
        <>
          <p className="error">{error}</p>
          <button className="boton" onClick={() => setIntento((n) => n + 1)}>
            Reintentar
          </button>
        </>
      ) : lugar === undefined ? (
        <p className="secundario">Buscando qué dirección hay ahí…</p>
      ) : lugar === null ? (
        <p className="aviso">Ahí no hay ninguna dirección. Suéltala sobre una calle o busca la dirección.</p>
      ) : (
        <>
          {lugar.metros > 0 && <p className="aviso">Ahí no hay ninguna calle. La más cercana está a {lugar.metros} m:</p>}
          <p>
            📍 <strong>{lugar.nombre}</strong>
          </p>
          <button className="boton boton-primario" onClick={() => props.alReemplazar(lugar)}>
            ✓ Reemplazar la ubicación
          </button>
        </>
      )}
      <div className="dos-columnas">
        <button className="boton" onClick={props.alBuscar}>
          🔎 Buscar dirección
        </button>
        <button className="boton" onClick={props.alCancelar}>
          Cancelar
        </button>
      </div>
    </div>
  );
}

/** Escribir otra dirección (o un edificio, unidad o sitio) y elegir uno de los resultados. */
export function BuscarUbicacion(props: {
  parada: Parada;
  numero: number;
  /** Resultado que se está mostrando en el mapa. */
  elegido: Lugar | null;
  alElegir: (lugar: Lugar | null) => void;
  alReemplazar: (lugar: Lugar) => void;
  alCancelar: () => void;
}) {
  const { parada, elegido } = props;
  const [texto, setTexto] = useState(() => {
    const direccion = direccionAUbicar(parada);
    return extraerNucleo(direccion)?.legible ?? direccion;
  });
  const [ciudad, setCiudad] = useState(parada.ciudad);
  const [resultados, setResultados] = useState<Lugar[] | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [error, setError] = useState('');

  async function buscar() {
    setBuscando(true);
    setError('');
    setResultados(null);
    props.alElegir(null);
    try {
      const lista = await buscarLugares(texto.trim(), ciudad.trim(), extraerNucleo(texto));
      setResultados(lista);
      if (lista.length) props.alElegir(lista[0]);
    } catch (e) {
      setError(textoError(e));
    } finally {
      setBuscando(false);
    }
  }

  return (
    <form
      className="hoja-inferior hoja-mover"
      role="dialog"
      aria-label="Buscar otra ubicación"
      onSubmit={(e) => {
        e.preventDefault();
        void buscar();
      }}
    >
      <p>
        <strong>{props.numero}.</strong> {parada.nombre}
      </p>
      <label className="campo">
        Dirección o lugar
        <input value={texto} onChange={(e) => setTexto(e.target.value)} enterKeyHint="search" />
      </label>
      <label className="campo">
        Municipio
        <input value={ciudad} onChange={(e) => setCiudad(e.target.value)} enterKeyHint="search" />
      </label>
      <button className="boton" type="submit" disabled={buscando || !texto.trim()}>
        {buscando ? 'Buscando…' : '🔎 Buscar'}
      </button>
      {error && <p className="error">{error}</p>}
      {resultados?.length === 0 && (
        <p className="aviso">No aparece en el mapa. Prueba con el nombre del edificio o arrastra el número en el mapa.</p>
      )}
      {resultados?.map((l) => (
        <button
          key={`${l.punto.lat},${l.punto.lng}`}
          type="button"
          className={`boton resultado-lugar${elegido === l ? ' boton-activo' : ''}`}
          aria-pressed={elegido === l}
          onClick={() => props.alElegir(l)}
        >
          📍 {l.nombre}
        </button>
      ))}
      <div className="dos-columnas">
        <button className="boton" type="button" onClick={props.alCancelar}>
          Cancelar
        </button>
        <button className="boton boton-primario" type="button" disabled={!elegido} onClick={() => elegido && props.alReemplazar(elegido)}>
          ✓ Reemplazar
        </button>
      </div>
    </form>
  );
}
