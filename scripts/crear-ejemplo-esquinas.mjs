// Excel de prueba con nombres inventados y esquinas públicas (no direcciones de clientes reales),
// para probar la geocodificación y la optimización contra OpenStreetMap.
import * as XLSX from 'xlsx';
import { writeFileSync } from 'node:fs';

const filas = [
  ['Destinatario', 'Teléfono', 'Ciudad', 'Dirección'],
  ['CLIENTE PRUEBA UNO', '3001112233', 'ITAGUI', 'Calle 51 # 50 - 20'],
  ['CLIENTE PRUEBA UNO', '3001112233', 'ITAGUI', 'Calle 51 # 50 - 20, local 2'],
  ['CLIENTE PRUEBA DOS', '3002223344', 'SABANETA', 'Carrera 45 # 70 Sur - 10'],
  ['CLIENTE PRUEBA TRES', '3003334455', 'LA ESTRELLA', 'Calle 80 Sur # 60 - 10'],
  ['CLIENTE PRUEBA CUATRO', '3004445566', 'ENVIGADO', 'Calle 38 Sur # 43 - 20'],
  ['CLIENTE PRUEBA CINCO', '3005556677', 'ITAGUI', 'Carrera 50 # 50 - 15'],
  ['CLIENTE PRUEBA SEIS', '3006667788', 'SABANETA', 'Calle 75 Sur # 45 - 30'],
  ['CLIENTE PRUEBA SIETE', '3007778899', 'ENVIGADO', 'Carrera 43 # 38 Sur - 30'],
  ['CLIENTE PRUEBA OCHO', '3008889900', 'ITAGUI', 'Parque principal, frente a la iglesia'],
];
const libro = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet(filas), 'Envios');
writeFileSync(process.argv[2], XLSX.write(libro, { type: 'buffer', bookType: 'xlsx' }));
console.log('ok');
