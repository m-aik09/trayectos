import { useState } from 'react';
import { Link } from 'react-router-dom';
import { guardarConfigIA, leerConfigIA, listarModelos, PROVEEDORES, type ProveedorIA } from '../lib/ia';

export default function Ajustes() {
  const inicial = leerConfigIA();
  const [proveedor, setProveedor] = useState<ProveedorIA>(inicial?.proveedor ?? 'groq');
  const [clave, setClave] = useState(inicial?.clave ?? '');
  const [modelos, setModelos] = useState<string[]>(inicial ? [inicial.modelo] : []);
  const [modelo, setModelo] = useState(inicial?.modelo ?? '');
  const [estado, setEstado] = useState<{ tipo: 'ok' | 'error' | 'info'; texto: string } | null>(null);
  const [probando, setProbando] = useState(false);

  const info = PROVEEDORES[proveedor];

  function cambiarProveedor(p: ProveedorIA) {
    setProveedor(p);
    setModelos([]);
    setModelo('');
    setEstado(null);
    if (inicial?.proveedor === p) {
      setClave(inicial.clave);
      setModelos([inicial.modelo]);
      setModelo(inicial.modelo);
    } else {
      setClave('');
    }
  }

  async function probar() {
    setProbando(true);
    setEstado({ tipo: 'info', texto: 'Conectando…' });
    try {
      const lista = await listarModelos(proveedor, clave.trim());
      if (!lista.length) throw new Error('La clave funciona, pero no se encontraron modelos que lean imágenes.');
      setModelos(lista);
      const elegido = lista.includes(modelo) ? modelo : lista[0];
      setModelo(elegido);
      guardarConfigIA({ proveedor, clave: clave.trim(), modelo: elegido });
      setEstado({ tipo: 'ok', texto: `✓ Conectado. Guardado con el modelo ${elegido}.` });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setEstado({
        tipo: 'error',
        texto: msg === 'Failed to fetch' ? 'No se pudo conectar (sin internet o el proveedor bloqueó la conexión).' : msg,
      });
    } finally {
      setProbando(false);
    }
  }

  function elegirModelo(m: string) {
    setModelo(m);
    if (clave.trim()) guardarConfigIA({ proveedor, clave: clave.trim(), modelo: m });
  }

  function borrar() {
    guardarConfigIA(null);
    setClave('');
    setModelos([]);
    setModelo('');
    setEstado({ tipo: 'info', texto: 'Se borró la clave de este celular.' });
  }

  return (
    <div className="pagina">
      <header className="barra">
        <Link to="/" className="boton-icono" aria-label="Volver">
          ←
        </Link>
        <h1>Ajustes</h1>
      </header>

      <main className="contenido">
        <section className="tarjeta">
          <h2>IA para leer fotos y PDF escaneados</h2>
          <p className="pequeno secundario">
            Los Excel, CSV y PDF con texto se leen sin IA. Para fotos de listados se usa una IA de visión con plan gratuito.
            Crea tu clave gratis y pégala aquí: se guarda solo en este celular.
          </p>

          <div className="estados">
            {(Object.keys(PROVEEDORES) as ProveedorIA[]).map((p) => (
              <button
                key={p}
                className={`boton${proveedor === p ? ' boton-activo' : ''}`}
                aria-pressed={proveedor === p}
                onClick={() => cambiarProveedor(p)}
              >
                {PROVEEDORES[p].nombre}
              </button>
            ))}
          </div>

          <p className="pequeno">
            1. Crea la clave en{' '}
            <a href={info.urlClave} target="_blank" rel="noopener noreferrer">
              {info.urlClave.replace('https://', '')}
            </a>
          </p>
          <label className="campo">
            2. Pega la clave
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={clave}
              onChange={(e) => setClave(e.target.value)}
              placeholder={proveedor === 'groq' ? 'gsk_…' : 'AIza…'}
            />
          </label>
          <button className="boton boton-primario" disabled={!clave.trim() || probando} onClick={probar}>
            3. Probar y guardar
          </button>

          {modelos.length > 0 && (
            <label className="campo">
              Modelo
              <select value={modelo} onChange={(e) => elegirModelo(e.target.value)}>
                {modelos.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </label>
          )}

          {estado && <p className={estado.tipo === 'error' ? 'error' : estado.tipo === 'ok' ? 'exito' : 'secundario'}>{estado.texto}</p>}

          <p className="aviso">{info.privacidad}</p>

          {inicial && (
            <button className="boton" onClick={borrar}>
              Borrar la clave de este celular
            </button>
          )}
        </section>
      </main>
    </div>
  );
}
