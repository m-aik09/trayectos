import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter, Route, Routes } from 'react-router-dom';
import { registerSW } from 'virtual:pwa-register';
import Inicio from './paginas/Inicio';
import VistaRuta from './paginas/VistaRuta';
import DetalleParada from './paginas/DetalleParada';
import Ajustes from './paginas/Ajustes';
import { iniciarNube } from './lib/estadoNube';

// La lectura de Excel pesa bastante: se carga solo al importar.
const Importar = lazy(() => import('./paginas/Importar'));
// El mapa (Leaflet) también se carga solo cuando se usa.
const OptimizarRuta = lazy(() => import('./paginas/OptimizarRuta'));
const MapaRuta = lazy(() => import('./paginas/MapaRuta'));
// El reporte usa Excel y pdf-lib.
const Reporte = lazy(() => import('./paginas/Reporte'));
const Respaldo = lazy(() => import('./paginas/Respaldo'));
const Cuenta = lazy(() => import('./paginas/Cuenta'));

const cargando = <p className="vacio">Cargando…</p>;
import './estilos.css';

registerSW({ immediate: true });
// Sincronización con la nube (solo si la versión publicada tiene configurado Supabase).
void iniciarNube();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HashRouter>
      <Routes>
        <Route path="/" element={<Inicio />} />
        <Route
          path="/importar"
          element={
            <Suspense fallback={<p className="vacio">Cargando…</p>}>
              <Importar />
            </Suspense>
          }
        />
        <Route path="/ajustes" element={<Ajustes />} />
        <Route
          path="/cuenta"
          element={
            <Suspense fallback={cargando}>
              <Cuenta />
            </Suspense>
          }
        />
        <Route
          path="/respaldo"
          element={
            <Suspense fallback={cargando}>
              <Respaldo />
            </Suspense>
          }
        />
        <Route path="/ruta/:id" element={<VistaRuta />} />
        <Route path="/ruta/:id/parada/:paradaId" element={<DetalleParada />} />
        <Route
          path="/ruta/:id/optimizar"
          element={
            <Suspense fallback={cargando}>
              <OptimizarRuta />
            </Suspense>
          }
        />
        <Route
          path="/ruta/:id/mapa"
          element={
            <Suspense fallback={cargando}>
              <MapaRuta />
            </Suspense>
          }
        />
        <Route
          path="/ruta/:id/reporte"
          element={
            <Suspense fallback={cargando}>
              <Reporte />
            </Suspense>
          }
        />
      </Routes>
    </HashRouter>
  </StrictMode>,
);
