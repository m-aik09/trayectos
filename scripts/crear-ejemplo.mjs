// Crea un Excel de prueba con la misma estructura que los archivos de envíos reales
// (encabezados desde la columna H, columna sin título con el corregimiento, filas ocultas por filtro).
// Todos los datos son inventados.
import * as XLSX from 'xlsx';
import { writeFileSync } from 'node:fs';

const enc = ['Guía', 'Fecha', 'Remitente', 'Producto', 'Peso', 'Valor', 'Estado', 'Destinatario', 'C.I. destinatario', 'Teléfono dest.', 'Ciudad', '', 'Dirección'];
const pre = ['G1', '2026-12-10', 'EMPRESA X', 'SOBRE', 0.1, 0, 'EN RUTA'];
const filas = [
  ['ANA PRUEBA GOMEZ', 10000001, 573000000001, 'ENVIGADO', 'ENVIGADO', 'CARRERA 41A # 33B - 07 SUR, BARRIO EJEMPLO INTERIOR 101'],
  ['MARIA PRUEBA LOPEZ', 10000002, 573000000002, 'ENVIGADO', 'ENVIGADO', 'CARRERA 36E # 41C - 110 SUR, UNIDAD RESIDENCIAL EJEMPLO APTO 302'],
  ['KARINA PRUEBA RUIZ', 10000003, 573000000003, 'ENVIGADO', 'ENVIGADO', 'CALLE 12A # 34B - 56 SUR, APTO 101 EDIFICIO EJEMPLO BARRIO LAS FLORES | ZONA 2'],
  ['KARINA PRUEBA RUIZ', 10000003, 573000000004, 'ENVIGADO', 'ENVIGADO', 'CALLE 12A # 34B - 56 SUR, APTO 101 EDIFICIO EJEMPLO ➖ BARRIO LAS FLORES'],
  ['GLORIA PRUEBA DIAZ', 10000005, 573000000005, 'ITAGUI', 'ITAGUI', 'CALLE 33 A # 61 A - 17, APT 202'],
  ['SANDRA PRUEBA MESA', 10000006, 573000000006, 'ITAGUI', 'ITAGUI', 'edificio Ejemplo, carrera 52a 4511 partamento 301'],
  ['CORINA PRUEBA VELEZ', 10000007, 573000000007, 'ITAGUI', 'ITAGUI', 'Callé 54a#57-21 ITAGÜÍ BARRIO CENTRO AL FRENTE DE LA TIENDA'],
  ['Fran Prueba Ríos', 10000008, 3000000008, 'LA ESTRELLA', 'LA ESTRELLA', 'Cl. 81 Sur #52-610, Unidad Ejemplo, La Estrella, Antioquia'],
  ['DANNY PRUEBA SOTO', 10000009, 573000000009, 'SABANETA', 'SABANETA', 'CALLE 71 # 42D - 48 SUR, APTO 703 EDIFICIO EJEMPLO'],
  ['DANNY PRUEBA SOTO', 10000009, 573000000010, 'SABANETA', 'SABANETA', 'CALLE 71 # 42D - 48 SUR, APTO 703 EDIFICIO EJEMPLO'],
  ['DANNY PRUEBA SOTO', 10000009, 573000000011, 'SABANETA', 'SABANETA', 'CALLE 71 # 42D - 48 SUR, APTO 703 EDIFICIO EJEMPLO'],
  ['YEIMY PRUEBA CANO', 10000012, 573000000012, 'MEDELLIN', 'SAN ANTONIO DEL PRADO', 'CALLE 45 # 53A - 09 SUR, URBANIZACION EJEMPLO VIA VIEJA'],
  ['FILA OCULTA FILTRO', 1, 573000000000, 'BELLO', 'BELLO', 'CALLE 1 # 2 - 3'],
];
const aoa = [enc, ...filas.map((f) => [...pre, ...f])];
const hoja = XLSX.utils.aoa_to_sheet(aoa);
hoja['!rows'] = [];
hoja['!rows'][aoa.length - 1] = { hidden: true };
const libro = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(libro, hoja, 'Envios');
writeFileSync(process.argv[2], XLSX.write(libro, { type: 'buffer', bookType: 'xlsx' }));
console.log('ok');
