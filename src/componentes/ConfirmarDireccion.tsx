import { useState } from 'react';
import { confirmarDireccion, type Parada } from '../db';
import { enColombia, interpretarConfirmada, textoCoordenadas } from '../lib/direccionConfirmada';

/**
 * Casilla para la dirección que confirma el cliente (normalmente por WhatsApp): otra dirección,
 * coordenadas o el enlace de la ubicación que envió por Maps o WhatsApp.
 */
export default function ConfirmarDireccion({ parada }: { parada: Parada }) {
  const guardada = parada.direccionConfirmada ?? '';
  const [texto, setTexto] = useState(guardada);
  const [aviso, setAviso] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null);

  const interpretada = interpretarConfirmada(texto);
  const sinCambios = texto.trim() === guardada;

  async function pegar() {
    setAviso(null);
    try {
      const pegado = (await navigator.clipboard.readText()).trim();
      if (!pegado) throw new Error('vacío');
      setTexto(pegado);
    } catch {
      setAviso({
        tipo: 'error',
        texto: 'No se pudo leer lo copiado. Mantén presionada la casilla y elige “Pegar”.',
      });
    }
  }

  async function guardar(valor: string) {
    await confirmarDireccion(parada, valor);
    setTexto(valor.trim());
    const tipo = interpretarConfirmada(valor)?.tipo;
    setAviso({
      tipo: 'ok',
      texto: !tipo
        ? 'Se quitó la dirección confirmada.'
        : tipo === 'coordenadas'
          ? '✓ Guardada. Waze irá directo a la ubicación que envió el cliente.'
          : tipo === 'enlace'
            ? '✓ Guardado. El enlace se abrirá en Maps.'
            : '✓ Guardada. Waze buscará esta dirección; usa “Organizar” para ubicarla en el mapa.',
    });
  }

  return (
    <section className="tarjeta">
      <h2>Dirección confirmada</h2>
      <p className="pequeno secundario">
        Escríbele al cliente con el botón 💬 WhatsApp y anota aquí la dirección correcta, o pega la ubicación que te
        envíe (coordenadas o enlace de Google Maps / WhatsApp).
      </p>
      <textarea
        className="nota"
        rows={2}
        placeholder="Ej.: Carrera 43A # 10-20 apto 301 · 6.244203, -75.581211 · https://maps.google.com/?q=…"
        value={texto}
        onChange={(e) => {
          setTexto(e.target.value);
          setAviso(null);
        }}
      />
      {interpretada && !sinCambios && <Vista interpretada={interpretada} />}
      <div className="botones-foto">
        <button className="boton" onClick={pegar}>
          📋 Pegar
        </button>
        <button className="boton boton-primario" onClick={() => guardar(texto)} disabled={sinCambios || !texto.trim()}>
          Guardar
        </button>
      </div>
      {guardada && (
        <button className="boton boton-pequeno" onClick={() => guardar('')}>
          Quitar dirección confirmada
        </button>
      )}
      {aviso && <p className={aviso.tipo === 'ok' ? 'exito' : 'error'}>{aviso.texto}</p>}
    </section>
  );
}

/** Muestra cómo se entendió lo escrito, antes de guardar. */
function Vista({ interpretada: c }: { interpretada: NonNullable<ReturnType<typeof interpretarConfirmada>> }) {
  if (c.tipo === 'coordenadas') {
    return (
      <p className="pequeno">
        📍 Coordenadas: <strong>{textoCoordenadas(c.punto)}</strong>
        {!enColombia(c.punto) && <span className="error"> — ⚠ quedan fuera de Colombia, revísalas.</span>}
      </p>
    );
  }
  if (c.tipo === 'enlace') {
    return (
      <p className="pequeno secundario">
        🔗 Enlace sin coordenadas (los enlaces cortos como maps.app.goo.gl no las muestran): se guardará para abrirlo en
        Maps. Si puedes, ábrelo, toca el punto y copia las coordenadas para que Waze vaya directo.
      </p>
    );
  }
  return <p className="pequeno secundario">🏠 Se usará como la dirección de entrega.</p>;
}
