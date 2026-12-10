# Trayectos — entrega de sobres

App web instalable (PWA) para gestionar rutas de entrega de sobres en Colombia.
Funciona en el celular, guarda todo en el propio dispositivo y no necesita servidor.

## Uso

```bash
npm install
npm run dev      # abre http://localhost:5180 (y en la red local, para probar desde el celular)
npm test         # pruebas de direcciones, teléfonos y agrupación
npm run build    # versión final en dist/
```

## Fase 1 (hecha)
- Importar Excel (.xlsx/.xls/.ods) o CSV; detecta sola la fila de encabezados y las columnas
  (Destinatario, C.I., Teléfono, Ciudad, Dirección) y propone la columna sin título junto a Ciudad como zona.
- Omite las filas ocultas por filtros del Excel (se puede desactivar).
- Cliente repetido (mismo nombre + misma dirección + misma ciudad) = una parada con N sobres.
  La dirección se compara por su núcleo ("Calle 12A #34B-56 Sur"), así que variaciones en apartamento o barrio no rompen la agrupación.
- Dirección mostrada tal cual viene en el archivo; al tocarla abre Waze navegando
  (se busca la forma limpia "Calle 12A #34B-56 Sur, Envigado, Colombia").
- Teléfonos (uno o varios por cliente) que abren el marcador.
- Paradas agrupadas por zona, con buscador.

## Fase 2 (hecha)
- Pantalla de detalle por cliente: estado (Entregado / No entregado / Reprogramado / Pendiente) con motivo.
- Fotos de evidencia con la cámara o desde la galería; se comprimen (máx. 1600 px) y llevan una marca
  con el cliente, fecha, hora y coordenadas (si el celular da la ubicación). Visor y borrado con confirmación.
- Nota libre por cliente (se guarda al escribir).
- Botón "Siguiente pendiente" para recorrer la ruta sin volver a la lista.
- Lista con barra de avance, filtros (Todas / Pendientes / Entregadas / Novedades) y colores por estado;
  recuerda el filtro y la posición al volver del detalle.
- Inicio muestra el avance de cada ruta.

## Fase 3 (hecha)
- "Organizar ruta": pide el punto de partida (ubicación actual por GPS o tocando el mapa),
  ubica las direcciones y propone el orden de entrega (vecino más cercano + 2-opt), terminando
  cada zona antes de pasar a la siguiente (opcional). Ordena solo las paradas pendientes.
- Geocodificación gratuita con Nominatim (OpenStreetMap), 1 consulta/segundo:
  placa exacta → esquina (se calcula dónde se cruzan las dos vías de la dirección colombiana) →
  calle → centro del barrio/municipio. Se recuerda cada dirección encontrada para rutas futuras.
  (Overpass se descartó: sus servidores públicos suelen estar saturados.)
- Mapa de la ruta (Leaflet + OpenStreetMap) con números por orden, colores por estado,
  borde punteado si la ubicación es aproximada, y modo "Corregir ubicaciones" arrastrando.
- "📍 Estoy en la puerta" en el detalle, y cada foto tomada con la cámara, guardan la ubicación GPS del cliente.
- Waze usa coordenadas solo cuando la ubicación es precisa (GPS, corregida o placa); si no, busca por texto.
- Orden manual con ▲▼.
- `npm run test:vivo` prueba la geocodificación real con esquinas públicas.

## Siguientes fases
4. PDF e imágenes: pdf.js + IA de visión gratuita (Groq o Gemini, con la clave del usuario).
5. Reporte exportable y publicación en un hosting HTTPS gratuito.

## Estructura
- `src/lib/direccion.ts` — reconoce direcciones colombianas y arma el enlace de Waze.
- `src/lib/telefono.ts` — normaliza teléfonos (+57).
- `src/lib/columnas.ts` — detección de encabezados y mapeo de columnas.
- `src/lib/agrupar.ts` — agrupa filas repetidas en paradas con N sobres.
- `src/lib/archivo.ts` — lectura de Excel/CSV con SheetJS.
- `src/db.ts` — base de datos local (IndexedDB con Dexie).
- `scripts/crear-ejemplo.mjs` — genera un Excel de prueba con datos inventados.
