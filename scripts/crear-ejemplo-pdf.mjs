// Crea dos PDF de prueba con datos inventados:
//  - <carpeta>/ejemplo-texto.pdf: tabla con texto (se lee sin IA), con título, dirección en dos renglones y 2 páginas.
//  - <carpeta>/ejemplo-escaneado.pdf: solo una imagen (simula un escaneo), si se pasa la ruta de un PNG.
// Uso: node scripts/crear-ejemplo-pdf.mjs <carpeta> [imagen.png]
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [carpeta, png] = process.argv.slice(2);

const doc = await PDFDocument.create();
const fuente = await doc.embedFont(StandardFonts.Helvetica);
const negrita = await doc.embedFont(StandardFonts.HelveticaBold);
const columnas = [40, 190, 280, 360];
const encabezado = ['Destinatario', 'Teléfono', 'Ciudad', 'Dirección'];
const paginas = [
  [
    ['ANA PRUEBA GOMEZ', '3001112233', 'ENVIGADO', ['CALLE 12A # 34B - 56 SUR,', 'APTO 101 EDIFICIO EJEMPLO']],
    ['LUIS PRUEBA DIAZ', '3002223344', 'ITAGUI', ['CARRERA 50 # 50 - 15']],
    ['ANA PRUEBA GOMEZ', '3004445566', 'ENVIGADO', ['CALLE 12A # 34B - 56 SUR, APTO 101']],
  ],
  [
    ['MARIA PRUEBA SOTO', '3005556677', 'SABANETA', ['CARRERA 45 # 70 SUR - 10']],
    ['JUAN PRUEBA RUIZ', '3006667788', 'LA ESTRELLA', ['CALLE 80 SUR # 60 - 10']],
  ],
];

paginas.forEach((filas, p) => {
  const pagina = doc.addPage([595, 842]);
  let y = 790;
  if (p === 0) {
    pagina.drawText('LISTADO DE ENVÍOS - DICIEMBRE', { x: 150, y, size: 14, font: negrita });
    y -= 40;
  }
  encabezado.forEach((t, i) => pagina.drawText(t, { x: columnas[i], y, size: 9, font: negrita }));
  y -= 18;
  for (const [nombre, tel, ciudad, dir] of filas) {
    [nombre, tel, ciudad].forEach((t, i) => pagina.drawText(t, { x: columnas[i], y, size: 9, font: fuente }));
    dir.forEach((t, k) => pagina.drawText(t, { x: columnas[3], y: y - k * 11, size: 9, font: fuente }));
    y -= 11 * dir.length + 9;
  }
});
writeFileSync(join(carpeta, 'ejemplo-texto.pdf'), await doc.save());

if (png) {
  const esc = await PDFDocument.create();
  const imagen = await esc.embedPng(readFileSync(png));
  const pagina = esc.addPage([imagen.width / 2, imagen.height / 2]);
  pagina.drawImage(imagen, { x: 0, y: 0, width: imagen.width / 2, height: imagen.height / 2 });
  writeFileSync(join(carpeta, 'ejemplo-escaneado.pdf'), await esc.save());
}
console.log('ok');
