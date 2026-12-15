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
  borde punteado si la ubicación es aproximada. Arrastrar un número sobre otro cambia el orden (intercambiar,
  antes o después); soltarlo en otro sitio muestra la dirección real que hay ahí y pide confirmar.
  También se puede buscar otra dirección o edificio para reemplazar la ubicación.
- "📍 Estoy en la puerta" en el detalle, y cada foto tomada con la cámara, guardan la ubicación GPS del cliente.
- Waze va a las coordenadas cuando la ubicación es buena (GPS, cliente, corregida, placa o esquina); si no, busca
  por texto y la tarjeta avisa que puede equivocarse.
- Orden manual con ▲▼.
- `npm run test:vivo` prueba la geocodificación real con esquinas públicas.

## Fase 4 (hecha)
- PDF con texto: se lee en el celular con pdf.js (sin internet). Se reconstruye la tabla
  por la posición del texto: ignora títulos, une celdas de dos renglones y omite el encabezado repetido en cada página.
- Fotos de listados (una o varias) y PDF escaneados: se leen con IA de visión gratuita
  (Groq o Google Gemini) usando la clave del usuario, guardada solo en el celular (⚙️ Ajustes).
  La app lista los modelos disponibles de la cuenta y recomienda uno. Se guarda una clave por proveedor:
  se puede pasar de Groq a Gemini (y volver) sin pegarla otra vez.
- Lo leído pasa por la misma revisión que un Excel (columnas, agrupación de sobres, vista previa).
- "✏️ Editar" en el detalle del cliente para corregir nombre, dirección, teléfonos, ciudad, zona o sobres.

## Fase 5 (hecha)
- "📄 Reporte" en cada ruta, todo generado en el celular (sin internet):
  - Resumen en texto para WhatsApp: totales, novedades con motivo y nota, pendientes. Compartir o copiar.
  - Excel: hoja "Resumen" (totales y motivos) y hoja "Paradas" (una fila por parada con estado,
    motivo, nota, hora, fotos y ubicación).
  - PDF con las fotos de evidencia: portada con resumen, motivos y detalle de cada parada.
    Fotos en buena calidad o livianas para WhatsApp; opción de incluir solo las paradas atendidas.
- Se comparte con el menú del teléfono (WhatsApp, correo, Drive) o se descarga.
- Publicada en GitHub Pages (HTTPS gratuito).

## Respaldo
- "💾 Respaldo" (desde el inicio): guarda en un archivo JSON todas las rutas, paradas, fotos y
  ubicaciones aprendidas, para subirlo a Drive o enviarlo por correo. No incluye la clave de IA.
- Restaurar agrega las rutas del archivo sin borrar nada y sin duplicar las que ya están.
- El inicio recuerda hacer un respaldo si nunca se ha hecho o pasó más de una semana.

## Sincronización entre dispositivos (Supabase, plan gratuito)
- Inicio de sesión con correo y contraseña ("☁️" en el inicio). Con la misma cuenta, el PC y el celular
  ven las mismas rutas, estados, motivos, notas, orden y ubicaciones corregidas.
- Primero en el dispositivo: sin señal la app sigue igual y sube los cambios cuando vuelve internet.
  Si el mismo cliente se cambia en dos dispositivos, gana el último cambio.
- Las fotos de evidencia y la clave de IA no se sincronizan (quedan en cada dispositivo).
- Cada cuenta solo ve sus datos (reglas RLS). No hay registro abierto: las cuentas se crean en Supabase.

Configuración (una sola vez):
1. Crear un proyecto nuevo en supabase.com (región East US, la más cercana a Colombia).
2. SQL Editor → pegar `supabase/trayectos.sql` → Run.
3. Authentication → Users → Add user → correo y contraseña, con "Auto Confirm User".
4. Authentication → Sign In / Providers → desactivar "Allow new users to sign up".
5. Project Settings → API Keys: copiar la Project URL y la clave **publishable** (nunca la secret).
6. GitHub → Settings → Secrets and variables → Actions → **Variables**: crear `VITE_SUPABASE_URL` y
   `VITE_SUPABASE_PUBLISHABLE_KEY`, y volver a publicar (Actions → Run workflow).
7. Para desarrollo: copiar `.env.example` como `.env.local` con los mismos valores.

## Publicar (GitHub Pages)
El flujo `.github/workflows/publicar.yml` compila, prueba y publica en cada `git push` a `main`.
En el repositorio: Settings → Pages → Source: **GitHub Actions**.
La app queda en `https://<usuario>.github.io/<repositorio>/`.

## Hook contra secretos
`.githooks/pre-commit` bloquea commits con archivos `.env`, llaves o claves (usa gitleaks si está instalado).
En un clon nuevo: `npm run hooks:instalar`.

## Estructura
- `src/lib/direccion.ts` — reconoce direcciones colombianas y arma el enlace de Waze.
- `src/lib/telefono.ts` — normaliza teléfonos (+57).
- `src/lib/columnas.ts` — detección de encabezados y mapeo de columnas.
- `src/lib/agrupar.ts` — agrupa filas repetidas en paradas con N sobres.
- `src/lib/archivo.ts` — lectura de Excel/CSV con SheetJS.
- `src/db.ts` — base de datos local (IndexedDB con Dexie).
- `src/lib/pdf.ts`, `src/lib/pdfTabla.ts` — lectura de PDF y reconstrucción de la tabla.
- `src/lib/ia.ts` — lectura de fotos con Groq o Gemini.
- `src/lib/reporte.ts`, `src/lib/reportePdf.ts` — resumen, Excel y PDF del reporte.
- `src/lib/compartir.ts` — compartir o descargar archivos desde el celular.
- `src/lib/respaldo.ts` — crear y restaurar el respaldo.
- `src/lib/sincronizar.ts` — lógica de sincronización (subir, bajar, conflictos, borrados).
- `src/lib/nube.ts`, `src/lib/estadoNube.ts` — conexión con Supabase y sincronización automática.
- `supabase/trayectos.sql` — tablas y reglas de seguridad del proyecto de Supabase.
- `scripts/crear-ejemplo*.mjs` — generan Excel y PDF de prueba con datos inventados.
