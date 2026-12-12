import { useState } from 'react';
import { cambiaUbicacion, editarParada, type Parada } from '../db';
import { formatearTelefono, separarTelefonos } from '../lib/telefono';

/** Formulario para corregir los datos de un cliente (p. ej. lo que la IA leyó mal). */
export default function EditarParada({ parada, alTerminar }: { parada: Parada; alTerminar: () => void }) {
  const [nombre, setNombre] = useState(parada.nombre);
  const [direccion, setDireccion] = useState(parada.direccion);
  const [telefonos, setTelefonos] = useState(parada.telefonos.map(formatearTelefono).join(' / '));
  const [ciudad, setCiudad] = useState(parada.ciudad);
  const [zona, setZona] = useState(parada.zona);
  const [documento, setDocumento] = useState(parada.documento);
  const [sobres, setSobres] = useState(String(parada.sobres));
  const [guardando, setGuardando] = useState(false);

  async function guardar() {
    setGuardando(true);
    await editarParada(parada, {
      nombre: nombre.trim(),
      direccion: direccion.trim(),
      telefonos: separarTelefonos(telefonos),
      ciudad: ciudad.trim(),
      zona: zona.trim() || ciudad.trim(),
      documento: documento.trim(),
      sobres: Math.max(1, Math.round(Number(sobres) || 1)),
    });
    alTerminar();
  }

  const cambiaDireccion = parada.lat != null && cambiaUbicacion(parada, direccion.trim(), ciudad.trim());

  return (
    <div className="formulario">
      <label className="campo">
        Nombre
        <input value={nombre} onChange={(e) => setNombre(e.target.value)} />
      </label>
      <label className="campo">
        Dirección (tal como debe aparecer)
        <textarea className="nota" rows={2} value={direccion} onChange={(e) => setDireccion(e.target.value)} />
      </label>
      <label className="campo">
        Teléfonos (separados por /)
        <input inputMode="tel" value={telefonos} onChange={(e) => setTelefonos(e.target.value)} />
      </label>
      <div className="dos-columnas">
        <label className="campo">
          Ciudad
          <input value={ciudad} onChange={(e) => setCiudad(e.target.value)} />
        </label>
        <label className="campo">
          Zona / barrio
          <input value={zona} onChange={(e) => setZona(e.target.value)} />
        </label>
      </div>
      <div className="dos-columnas">
        <label className="campo">
          Cédula
          <input inputMode="numeric" value={documento} onChange={(e) => setDocumento(e.target.value)} />
        </label>
        <label className="campo">
          Sobres
          <input type="number" min={1} inputMode="numeric" value={sobres} onChange={(e) => setSobres(e.target.value)} />
        </label>
      </div>
      {cambiaDireccion && (
        <p className="pequeno secundario">
          Al cambiar la dirección se borrará su ubicación en el mapa; usa “Organizar” para buscarla de nuevo.
        </p>
      )}
      <div className="dos-columnas">
        <button className="boton" onClick={alTerminar} disabled={guardando}>
          Cancelar
        </button>
        <button className="boton boton-primario" onClick={guardar} disabled={guardando || !nombre.trim()}>
          Guardar
        </button>
      </div>
    </div>
  );
}
