// Parser del TABLERO · los TOPES (orden 30-12-C, frente 3): texto, linea, celda, columnas y marcas seguidas. Lo que pase de un tope se ignora y se avisa UNA vez con una linea fija sin textos;
// un TABLERO normal no llega a ninguno y su salida no cambia (la prueba de igualdad de salida esta en `tablero-igualdad-salida.test.mjs`). Datos inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parsearTablero, leerTablero, AVISO_TABLERO_TOPE, TOPE_TABLERO_FILAS } from '../../recolector/fuente-tablero.mjs';
import { TOPE_CELDA_CHARS, TOPE_COLUMNAS, TOPE_MARCAS_SEGUIDAS, TOPE_TABLERO_CHARS } from '../../recolector/tablero-topes.mjs';
import { TOPE_BANDEJA_BYTES } from '../../recolector/constantes.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { AHORA, CABECERA, filaConCelda } from './apoyo/tablero-hostil.mjs';

const MARCADOR = 'Zzcentinela';
/** Parsea y recoge cuantas veces avisa el parser (y con que argumentos). */
function parsear(texto) {
  const avisos = [];
  const filas = parsearTablero(texto, { ahoraMs: AHORA, alRecortar: (...args) => avisos.push(args) });
  return { filas, avisos };
}
/** Una fila [009] cuya celda Estado CRUDA (con su espacio antes y despues) mide exactamente `largoCrudo` y termina en `cola`. */
const estadoDeLargoCrudo = (largoCrudo, cola) => filaConCelda('estado', `${'x'.repeat(largoCrudo - 2 - cola.length)}${cola}`);

test('el tope de celda: la palabra clave que termina dentro de los TOPE_CELDA_CHARS caracteres crudos cuenta; la que pasa del tope se ignora, y se avisa una vez', () => {
  const dentro = parsear(CABECERA + estadoDeLargoCrudo(TOPE_CELDA_CHARS, 'pausa'));
  assert.equal(dentro.filas[0].estado, 'EN_PAUSA');
  assert.equal(dentro.avisos.length, 0, 'justo en el tope no se recorta nada');
  const soloElEspacio = parsear(CABECERA + estadoDeLargoCrudo(TOPE_CELDA_CHARS + 1, 'pausa'));
  assert.equal(soloElEspacio.filas[0].estado, 'EN_PAUSA', 'con un caracter de mas solo se pierde el espacio del final...');
  assert.equal(soloElEspacio.avisos.length, 1, '...pero ya se avisa');
  const unaLetra = parsear(CABECERA + estadoDeLargoCrudo(TOPE_CELDA_CHARS + 2, 'pausa'));
  assert.equal(unaLetra.filas[0].estado, 'ESPERA', 'se pierde la ultima letra de «pausa»');
  assert.equal(unaLetra.avisos.length, 1);
  const lejos = parsear(CABECERA + estadoDeLargoCrudo(TOPE_CELDA_CHARS * 3, 'pausa'));
  assert.equal(lejos.filas[0].estado, 'ESPERA');
  assert.equal(lejos.avisos.length, 1, 'UNA sola vez por corrida');
  assert.deepEqual(lejos.avisos[0], [], 'el aviso no lleva argumentos: ningun texto');
});

test('el tope de celda: una fecha o la hora de [008] pasada del tope tampoco cuentan; lo de antes del tope sale igual que siempre', () => {
  const relleno = 'x'.repeat(TOPE_CELDA_CHARS);
  const fila = parsear(`${CABECERA}| IDC | [009] Cerebro | Arranque · fase A en construcción ${relleno} 07-03 09:40 | PR 3 de la fase A | — | — | x |`).filas[0];
  assert.equal(fila.fecha, null, 'la fecha esta pasado el tope');
  assert.equal(fila.fase, 'Arranque · fase A en construcción', 'el comienzo de la celda siempre esta dentro');
  const fila008 = parsear(`${CABECERA}| IDC | [008] Inversiones | ${relleno} en producción abcdef0 · 07-03 09:40 | — | — | — | x |`).filas[0];
  assert.equal(fila008.produccion, undefined, '«en produccion» esta pasado el tope: no hay hora de despliegue');
  const dentro = parsear(`${CABECERA}| IDC | [008] Inversiones | en producción abcdef0 · 07-03 09:40 | — | — | — | x |`).filas[0];
  assert.equal(dentro.produccion.hex, 'abcdef0');
});

test('el tope de celda no toca el titulo: sus primeros 60 caracteres salen como siempre aunque la celda pase del tope', () => {
  const titulo = parsear(`${CABECERA}| IDC | [009] ${'Cerebro '.repeat(2000)} | En curso | — | — | — | x |`);
  assert.equal(titulo.filas[0].titulo.length, 60);
  assert.ok(titulo.filas[0].titulo.startsWith('Cerebro Cerebro'));
  assert.equal(titulo.avisos.length, 1);
});

test('NO hay tope de linea: una celda enorme se acota ella sola y las celdas que le siguen en la fila salen como siempre', () => {
  const celdaEnorme = 'x'.repeat(TOPE_CELDA_CHARS * 30);
  const fila = parsear(`${CABECERA}| IDC | [009] Cerebro | En curso ${celdaEnorme} | PR 3 de la fase B | 05-ene | — | x |`);
  assert.equal(fila.filas[0].estado, 'EN_CURSO');
  assert.equal(fila.filas[0].siguiente, 'PR 3 de la fase B', 'la celda que sigue a la enorme no se pierde');
  assert.equal(fila.filas[0].hito, '2027-01-05');
  assert.equal(fila.avisos.length, 1, 'avisa del recorte de la celda');
});

test('el tope de columnas: la cabecera con «Iniciativa» en la columna TOPE_COLUMNAS vale; en la TOPE_COLUMNAS + 1 no hay tabla, y se avisa', () => {
  const tablaCon = (posicion) => {
    const nombres = Array.from({ length: posicion }, (_, i) => (i === posicion - 1 ? 'Iniciativa' : 'c'));
    const datos = Array.from({ length: posicion }, (_, i) => (i === posicion - 1 ? '[009] Cerebro' : 'c'));
    return `| ${nombres.join(' | ')} |\n|${' --- |'.repeat(posicion)}\n| ${datos.join(' | ')} |`;
  };
  const dentro = parsear(tablaCon(TOPE_COLUMNAS));
  assert.deepEqual(dentro.filas.map((f) => f.codigo), ['[009]']);
  assert.equal(dentro.avisos.length, 0);
  const fuera = parsear(tablaCon(TOPE_COLUMNAS + 1));
  assert.deepEqual(fuera.filas, []);
  assert.equal(fuera.avisos.length, 1);
});

test('el tope de texto: una fila despues de TOPE_TABLERO_CHARS caracteres no se lee; una justo antes, si; se avisa una vez', () => {
  const fila = '| IDC | [009] Cerebro | En curso | — | — | — | x |';
  const antes = `${CABECERA}${fila}\n`;
  // el relleno son lineas «|» (una fila sin iniciativa no termina la tabla); una barra mas en la primera ajusta el largo cuando es impar
  const relleno = (largo) => `${largo % 2 === 1 ? '|' : ''}${'|\n'.repeat(Math.floor(largo / 2))}`;
  const justo = `${antes}${relleno(TOPE_TABLERO_CHARS - antes.length - fila.length)}${fila}`;
  assert.equal(justo.length, TOPE_TABLERO_CHARS);
  const a = parsear(justo);
  assert.equal(a.filas.length, 2);
  assert.equal(a.avisos.length, 0);
  const pasado = `${antes}${relleno(TOPE_TABLERO_CHARS)}${fila}`;
  const b = parsear(pasado);
  assert.equal(b.filas.length, 1, 'la fila de despues del tope no se lee');
  assert.equal(b.avisos.length, 1);
});

test('el tope de marcas seguidas: la normalizacion no se cuelga y la palabra clave con marcas de sobra se reconoce igual que antes', () => {
  const conMarcas = (n) => parsear(`${CABECERA}${filaConCelda('estado', `pa${'\u0301'.repeat(n)}usa`)}`);
  const pocas = conMarcas(TOPE_MARCAS_SEGUIDAS);
  assert.equal(pocas.filas[0].estado, 'EN_PAUSA', 'las marcas de tilde se descartan al normalizar');
  assert.equal(pocas.avisos.length, 0);
  const muchas = conMarcas(TOPE_MARCAS_SEGUIDAS * 40);
  assert.equal(muchas.filas[0].estado, 'EN_PAUSA', 'las marcas que sobran son tildes: el resultado es el mismo');
  assert.equal(muchas.avisos.length, 1);
});

test('el tope de filas: el parser se detiene al llegar a TOPE_TABLERO_FILAS y da las MISMAS filas, en orden, que si hubiera recorrido todo', () => {
  const filas = (n) => Array.from({ length: n }, (_, i) => `| IDC | [009] Fila ${i} | En curso | — | — | — | x |`).join('\n');
  const exacto = parsear(CABECERA + filas(TOPE_TABLERO_FILAS)).filas;
  const mas = parsear(CABECERA + filas(TOPE_TABLERO_FILAS + 500)).filas;
  assert.equal(mas.length, TOPE_TABLERO_FILAS);
  assert.deepEqual(mas, exacto);
  assert.equal(mas[0].titulo, 'Fila 0');
  assert.equal(mas.at(-1).titulo, `Fila ${TOPE_TABLERO_FILAS - 1}`);
  const inv = Array.from({ length: TOPE_TABLERO_FILAS + 50 }, () => '| INV | Ahorro demo | En curso | — | — | — | x |').join('\n');
  const etiquetas = parsear(CABECERA + inv).filas.map((f) => f.titulo);
  assert.equal(etiquetas.length, TOPE_TABLERO_FILAS);
  assert.equal(etiquetas.at(-1), `Ahorro ${TOPE_TABLERO_FILAS}`, 'las filas INV se numeran sobre las que salen');
});

test('un TABLERO normal no llega a ningun tope: no avisa y una celda Estado de varios cientos de caracteres sale entera (la fecha del final cuenta)', () => {
  const normal = parsear(`${CABECERA}${filaConCelda('estado', `Arranque · fase A en construcción ${'texto inventado '.repeat(60)} · 07-03 09:40`)}`);
  assert.equal(normal.avisos.length, 0);
  assert.equal(normal.filas[0].fecha, '2027-03-07');
});

test('alRecortar que no es una funcion, o ausente, no rompe el parser', () => {
  const texto = `${CABECERA}${estadoDeLargoCrudo(TOPE_CELDA_CHARS * 2, 'pausa')}`;
  assert.equal(parsearTablero(texto, { ahoraMs: AHORA, alRecortar: 7 }).length, 1);
  assert.equal(parsearTablero(texto, { ahoraMs: AHORA }).length, 1);
});

test('leerTablero registra UNA linea fija sin textos cuando un tope recorta el TABLERO, y nada si no; un registrar que lanza no corta la lectura', async () => {
  assert.equal(AVISO_TABLERO_TOPE, 'aviso: tablero recortado por tope');
  await conTemporal(async (d) => {
    const normal = path.join(d, 'normal.md');
    fs.writeFileSync(normal, `${CABECERA}| IDC | [009] Cerebro | En curso | — | — | — | x |`);
    const lineas = [];
    const a = await leerTablero({ archivo: normal, ahoraMs: AHORA, registrar: (l) => lineas.push(l) });
    assert.equal(a.ok, true);
    assert.deepEqual(lineas, []);
    const hostil = path.join(d, 'hostil.md');
    fs.writeFileSync(hostil, `${CABECERA}| IDC | [009] Cerebro | ${MARCADOR} ${'['.repeat(TOPE_CELDA_CHARS * 4)} | PR 3 | — | — | x |`);
    const b = await leerTablero({ archivo: hostil, ahoraMs: AHORA, registrar: (l) => lineas.push(l) });
    assert.equal(b.ok, true);
    assert.deepEqual(lineas, [AVISO_TABLERO_TOPE]);
    assert.ok(!lineas[0].includes(MARCADOR));
    const c = await leerTablero({ archivo: hostil, ahoraMs: AHORA, registrar: () => { throw new Error('x'); } });
    assert.equal(c.ok, true, 'un registrar que lanza no corta la lectura');
    assert.equal(c.valor[0].siguiente, 'PR 3');
    assert.equal((await leerTablero({ archivo: hostil, ahoraMs: AHORA })).ok, true, 'sin registrar tampoco falla');
  });
});

test('los topes son enteros positivos y guardan la proporcion que los hace inofensivos para la tabla real (siete columnas caben; el texto no pasa del tope del archivo)', () => {
  for (const t of [TOPE_CELDA_CHARS, TOPE_COLUMNAS, TOPE_MARCAS_SEGUIDAS, TOPE_TABLERO_CHARS]) assert.ok(Number.isInteger(t) && t > 0);
  assert.ok(TOPE_TABLERO_CHARS <= TOPE_BANDEJA_BYTES, 'no se parsea mas de lo que leerTablero deja leer');
  assert.ok(TOPE_COLUMNAS >= 7);
});

test('los topes no son tan bajos que recorten un TABLERO real: celdas de varios KiB, tablas de hasta unas decenas de columnas, tildes con varias marcas', () => {
  const KIB = 1024;
  assert.ok(TOPE_CELDA_CHARS >= 4 * KIB && TOPE_CELDA_CHARS <= 64 * KIB, `celda: ${TOPE_CELDA_CHARS}`);
  assert.ok(TOPE_COLUMNAS >= 16 && TOPE_COLUMNAS <= 128, `columnas: ${TOPE_COLUMNAS}`);
  assert.ok(TOPE_MARCAS_SEGUIDAS >= 4 && TOPE_MARCAS_SEGUIDAS <= 16, `marcas: ${TOPE_MARCAS_SEGUIDAS}`);
  assert.ok(TOPE_TABLERO_CHARS >= 512 * KIB, `texto: ${TOPE_TABLERO_CHARS}`);
  const larga = parsear(`${CABECERA}${filaConCelda('estado', `Fase A en construcción ${'texto inventado '.repeat(220)} · 07-03 09:40`)}`);
  assert.equal(larga.avisos.length, 0, 'una celda de unos 3,5 KiB no se recorta');
  assert.equal(larga.filas[0].fecha, '2027-03-07');
  const marcas = parsear(`${CABECERA}${filaConCelda('estado', `pa${'\u0301\u0316\u0323'.repeat(2)}usa`)}`);
  assert.equal(marcas.avisos.length, 0, 'seis marcas seguidas no se recortan');
});
