import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { borrarDatosLocalesYUsarCuenta, entrar, salir, sincronizarAhora, usarEstadoNube, type FaseNube } from '../lib/estadoNube';
import { fechaHora } from '../lib/reporte';

const TEXTO_FASE: Record<FaseNube, string> = {
  sin_configurar: 'Sin configurar',
  cargando: 'Cargando…',
  sin_sesion: 'Sin iniciar sesión',
  sincronizando: 'Sincronizando…',
  al_dia: '✓ Todo sincronizado',
  pendiente: 'Cambios por subir',
  error: 'No se pudo sincronizar',
  otra_cuenta: 'Datos de otra cuenta',
};

export default function Cuenta() {
  const nube = usarEstadoNube();
  const [correo, setCorreo] = useState('');
  const [contrasena, setContrasena] = useState('');
  const [entrando, setEntrando] = useState(false);
  const [error, setError] = useState('');
  const [confirmarBorrado, setConfirmarBorrado] = useState(false);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setError('');
    setEntrando(true);
    try {
      await entrar(correo, contrasena);
      setContrasena('');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setEntrando(false);
    }
  }

  const conSesion = ['sincronizando', 'al_dia', 'pendiente', 'error'].includes(nube.fase) && !!nube.correo;

  return (
    <div className="pagina">
      <header className="barra">
        <Link to="/" className="boton-icono" aria-label="Volver">
          ←
        </Link>
        <h1>Cuenta y sincronización</h1>
      </header>

      <main className="contenido">
        {nube.fase === 'sin_configurar' && (
          <section className="tarjeta">
            <h2>☁️ Sincronización no configurada</h2>
            <p className="secundario">
              Esta versión de la app no tiene conectado el proyecto de Supabase. Mientras tanto, los datos se guardan
              solo en este dispositivo; usa el <Link to="/respaldo">respaldo</Link> para pasarlos a otro.
            </p>
          </section>
        )}

        {nube.fase === 'cargando' && <p className="vacio">Cargando…</p>}

        {nube.fase === 'sin_sesion' && (
          <section className="tarjeta">
            <h2>☁️ Iniciar sesión</h2>
            <p className="pequeno secundario">
              Entra con la misma cuenta en el celular y en el PC para ver las mismas rutas, estados y notas en los dos.
            </p>
            <form className="formulario" onSubmit={enviar}>
              <label className="campo">
                Correo
                <input
                  type="email"
                  autoComplete="username"
                  required
                  value={correo}
                  onChange={(e) => setCorreo(e.target.value)}
                />
              </label>
              <label className="campo">
                Contraseña
                <input
                  type="password"
                  autoComplete="current-password"
                  required
                  value={contrasena}
                  onChange={(e) => setContrasena(e.target.value)}
                />
              </label>
              <button className="boton boton-primario boton-grande" disabled={entrando}>
                {entrando ? 'Entrando…' : 'Entrar'}
              </button>
            </form>
            {error && <p className="error">{error}</p>}
            <p className="pequeno secundario">
              Las cuentas se crean desde el panel de Supabase del proyecto (no hay registro abierto).
            </p>
          </section>
        )}

        {nube.fase === 'otra_cuenta' && (
          <section className="tarjeta">
            <h2>⚠️ Este dispositivo tiene datos de otra cuenta</h2>
            <p className="secundario">
              Entraste como <strong>{nube.correo}</strong>, pero las rutas de este dispositivo son de otra cuenta. Para no
              mezclarlas, no se sincroniza nada.
            </p>
            <p className="pequeno secundario">
              Si quieres usar esta cuenta aquí, primero haz un <Link to="/respaldo">respaldo</Link> y luego borra los datos
              de este dispositivo. Las rutas de la otra cuenta siguen en la nube.
            </p>
            {!confirmarBorrado ? (
              <button className="boton boton-peligro" onClick={() => setConfirmarBorrado(true)}>
                Borrar los datos de este dispositivo
              </button>
            ) : (
              <>
                <p className="aviso">
                  Se borrarán de este dispositivo todas las rutas, paradas y fotos. Las fotos no están en la nube: si no
                  hiciste respaldo, se pierden. ¿Continuar?
                </p>
                <div className="botones-reporte">
                  <button className="boton boton-peligro" onClick={() => borrarDatosLocalesYUsarCuenta()}>
                    Sí, borrar y usar esta cuenta
                  </button>
                  <button className="boton" onClick={() => setConfirmarBorrado(false)}>
                    Cancelar
                  </button>
                </div>
              </>
            )}
            <button className="boton" onClick={() => salir()}>
              Cerrar sesión
            </button>
          </section>
        )}

        {conSesion && (
          <section className="tarjeta">
            <h2>☁️ {TEXTO_FASE[nube.fase]}</h2>
            <p>
              Cuenta: <strong>{nube.correo}</strong>
            </p>
            <p className="pequeno secundario">
              {nube.ultima ? `Última sincronización: ${fechaHora(nube.ultima)}` : 'Todavía no se ha sincronizado.'}
              {nube.pendientes > 0 && ` · ${nube.pendientes} cambio(s) por subir`}
            </p>
            {nube.fase === 'error' && nube.error && <p className="error">{nube.error}</p>}
            <button className="boton boton-primario" disabled={nube.fase === 'sincronizando'} onClick={() => sincronizarAhora()}>
              {nube.fase === 'sincronizando' ? 'Sincronizando…' : 'Sincronizar ahora'}
            </button>
            <p className="pequeno secundario">
              Se sincroniza solo: al abrir la app, al volver internet y unos segundos después de cada cambio. Sin señal,
              la app sigue funcionando y sube los cambios después.
            </p>
            <p className="aviso">
              Las fotos de evidencia no se sincronizan: quedan en el dispositivo donde se tomaron (y en el respaldo). La
              clave de IA tampoco: regístrala en cada dispositivo.
            </p>
            <button className="boton" onClick={() => salir()}>
              Cerrar sesión
            </button>
          </section>
        )}
      </main>
    </div>
  );
}
