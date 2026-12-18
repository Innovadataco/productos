// Candado de estructura de AGENTS.md de 009. Nace de la corrupción de un PR anterior: un bloque del archivo
// quedó duplicado (encabezado, «## Stack» y todo lo demás dos veces) y nadie lo vio.
// `revisarAgents(texto)` devuelve la lista de hallazgos (vacía = sano) y se prueba con copias
// sintéticas; el último grupo la aplica al archivo real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ_009 = join(dirname(fileURLToPath(import.meta.url)), '..');
const LARGO_LINEA_LARGA = 80;
const MARCA_CONTROL = '**📋 Control del documento**';

const cuenta = (lineas, regex) => lineas.filter((l) => regex.test(l)).length;

// «2.9» < «2.10»: se compara parte por parte como número, nunca como texto.
function compararVersiones(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const diferencia = (a[i] ?? 0) - (b[i] ?? 0);
    if (diferencia !== 0) return diferencia;
  }
  return 0;
}

const partes = (m) => [Number(m[1]), Number(m[2])];

/**
 * @param {string} texto contenido de AGENTS.md
 * @returns {string[]} hallazgos; vacío si la estructura es sana
 */
export function revisarAgents(texto) {
  if (typeof texto !== 'string') return ['el texto no es una cadena'];
  const hallazgos = [];
  const lineas = texto.split('\n');

  const stacks = cuenta(lineas, /^## Stack$/);
  if (stacks !== 1) hallazgos.push(`«## Stack» aparece ${stacks} veces (debe ser 1)`);

  const encabezados = cuenta(lineas, /^# AGENTS\.md/);
  if (encabezados !== 1) hallazgos.push(`«# AGENTS.md» aparece ${encabezados} veces (debe ser 1)`);

  const indicesControl = lineas.flatMap((l, i) => (l.includes(MARCA_CONTROL) ? [i] : []));
  if (indicesControl.length !== 1) {
    hallazgos.push(`la línea de control en negrita aparece ${indicesControl.length} veces (debe ser 1)`);
  }

  const versiones = lineas.flatMap((l, i) => {
    const m = /^>\s*v(\d+)\.(\d+)\b/.exec(l);
    return m ? [{ i, v: partes(m) }] : [];
  });
  if (indicesControl.length === 1) {
    const control = /·\s*v(\d+)\.(\d+)\s*·/.exec(lineas[indicesControl[0]]);
    if (!control) {
      hallazgos.push('la línea de control no trae una versión «vX.Y»');
    } else {
      const vigente = partes(control);
      const mayor = versiones.find((o) => compararVersiones(o.v, vigente) >= 0);
      if (mayor) {
        hallazgos.push(`la versión de la línea de control (v${vigente.join('.')}) no es la mayor: hay v${mayor.v.join('.')}`);
      }
      const arriba = versiones.find((o) => o.i < indicesControl[0]);
      if (arriba) hallazgos.push('la línea de control no está arriba del bloque de versiones');
    }
  }

  let anterior = '';
  lineas.forEach((l, i) => {
    if (l.trim() === '') return;
    if (l.length > LARGO_LINEA_LARGA && l === anterior) {
      hallazgos.push(`línea larga duplicada de forma consecutiva (línea ${i + 1})`);
    }
    anterior = l;
  });

  return hallazgos;
}

// ---- Copias sintéticas ---------------------------------------------------------------------------

const LARGA = `${'texto largo de una regla del producto '.repeat(3)}fin`;
const BLOQUE_CUERPO = ['# AGENTS.md · prueba', '', 'Intro.', '', '## Stack', '- uno', `- ${LARGA}`, '', '## Datos', '- dos'];
const BLOQUE_CONTROL = [
  `> ${MARCA_CONTROL} · v2.10 · cambio vigente`,
  '> v2.9 · cambio anterior',
  '> v2.8 · cambio más viejo',
  '> v1.0 · creación',
];
const unir = (...bloques) => `${bloques.flat().join('\n')}\n`;
const SANO = unir(BLOQUE_CUERPO, ['', '---'], BLOQUE_CONTROL);

test('la copia sana no tiene hallazgos', () => {
  assert.deepEqual(revisarAgents(SANO), []);
});

test('dos «## Stack» dan hallazgo', () => {
  const texto = unir(BLOQUE_CUERPO, ['## Stack', '- otro'], BLOQUE_CONTROL);
  const hallazgos = revisarAgents(texto);
  assert.equal(hallazgos.length, 1, hallazgos.join(' | '));
  assert.match(hallazgos[0], /«## Stack» aparece 2 veces/);
});

test('sin ningún «## Stack» da hallazgo', () => {
  const texto = unir(BLOQUE_CUERPO.filter((l) => l !== '## Stack'), BLOQUE_CONTROL);
  assert.match(revisarAgents(texto).join('|'), /«## Stack» aparece 0 veces/);
});

test('el bloque repetido (la corrupción de un PR anterior) da hallazgo de encabezado y de Stack', () => {
  const texto = unir(BLOQUE_CUERPO, BLOQUE_CUERPO, BLOQUE_CONTROL);
  const hallazgos = revisarAgents(texto).join('|');
  assert.match(hallazgos, /«# AGENTS\.md» aparece 2 veces/);
  assert.match(hallazgos, /«## Stack» aparece 2 veces/);
});

test('un segundo «# AGENTS.md» suelto da hallazgo', () => {
  const texto = unir(BLOQUE_CUERPO, ['# AGENTS.md · copia'], BLOQUE_CONTROL);
  assert.match(revisarAgents(texto).join('|'), /«# AGENTS\.md» aparece 2 veces/);
});

test('dos líneas de control en negrita dan hallazgo', () => {
  const texto = unir(BLOQUE_CUERPO, BLOQUE_CONTROL, [`> ${MARCA_CONTROL} · v1.5 · duplicada`]);
  assert.match(revisarAgents(texto).join('|'), /línea de control en negrita aparece 2 veces/);
});

test('sin línea de control en negrita da hallazgo', () => {
  const texto = unir(BLOQUE_CUERPO, BLOQUE_CONTROL.slice(1));
  assert.match(revisarAgents(texto).join('|'), /línea de control en negrita aparece 0 veces/);
});

test('la línea de control con versión menor que otra «> vX.Y» da hallazgo', () => {
  const texto = unir(BLOQUE_CUERPO, [`> ${MARCA_CONTROL} · v2.8 · vigente`, '> v2.9 · mayor que la de control', '> v1.0 · creación']);
  assert.match(revisarAgents(texto).join('|'), /no es la mayor: hay v2\.9/);
});

test('la versión se compara como número: v2.10 gana a v2.9 y v2.9 pierde ante v2.10', () => {
  const gana = unir(BLOQUE_CUERPO, [`> ${MARCA_CONTROL} · v2.10 · vigente`, '> v2.9 · anterior']);
  assert.deepEqual(revisarAgents(gana), []);
  const pierde = unir(BLOQUE_CUERPO, [`> ${MARCA_CONTROL} · v2.9 · vigente`, '> v2.10 · mayor']);
  assert.match(revisarAgents(pierde).join('|'), /no es la mayor: hay v2\.10/);
});

test('la versión mayor de otra familia (v3.0) también cuenta, y la repetida cuenta como no mayor', () => {
  const otraFamilia = unir(BLOQUE_CUERPO, [`> ${MARCA_CONTROL} · v2.99 · vigente`, '> v3.0 · mayor']);
  assert.match(revisarAgents(otraFamilia).join('|'), /no es la mayor: hay v3\.0/);
  const repetida = unir(BLOQUE_CUERPO, [`> ${MARCA_CONTROL} · v2.5 · vigente`, '> v2.5 · misma versión']);
  assert.match(revisarAgents(repetida).join('|'), /no es la mayor/);
});

test('la línea de control debajo de otra versión da hallazgo de posición', () => {
  const texto = unir(BLOQUE_CUERPO, ['> v1.0 · creación', `> ${MARCA_CONTROL} · v2.0 · vigente`]);
  assert.match(revisarAgents(texto).join('|'), /no está arriba/);
});

test('la línea de control sin versión da hallazgo', () => {
  const texto = unir(BLOQUE_CUERPO, [`> ${MARCA_CONTROL} · sin número · vigente`, '> v1.0 · creación']);
  assert.match(revisarAgents(texto).join('|'), /no trae una versión/);
});

test('dos líneas largas idénticas consecutivas dan hallazgo; con una línea distinta o corta en medio, no', () => {
  const con = (...medio) => unir(['# AGENTS.md · prueba', '', '## Stack', `- ${LARGA}`, ...medio, `- ${LARGA}`], BLOQUE_CONTROL);
  assert.match(revisarAgents(con()).join('|'), /línea larga duplicada/);
  assert.match(revisarAgents(con('')).join('|'), /línea larga duplicada/, 'un blanco en medio no la disculpa');
  assert.deepEqual(revisarAgents(con('- otra regla distinta')), []);
  const cortas = unir(['# AGENTS.md · prueba', '', '## Stack', '- igual', '- igual'], BLOQUE_CONTROL);
  assert.deepEqual(revisarAgents(cortas), [], 'las líneas cortas repetidas no cuentan');
});

test('una entrada que no es cadena da hallazgo y no lanza', () => {
  for (const malo of [null, undefined, 7, {}]) {
    assert.deepEqual(revisarAgents(malo), ['el texto no es una cadena']);
  }
});

test('un texto vacío da hallazgos (no hay verde vacío)', () => {
  assert.ok(revisarAgents('').length >= 3);
});

// ---- El archivo real -----------------------------------------------------------------------------

const REAL = readFileSync(join(RAIZ_009, 'AGENTS.md'), 'utf8');

test('AGENTS.md real: estructura sana (un solo Stack, un encabezado, una línea de control vigente y la mayor)', () => {
  assert.deepEqual(revisarAgents(REAL), []);
});

test('AGENTS.md real: el encabezado es la primera línea y la prueba no es vacía (hay un bloque de control largo)', () => {
  assert.match(REAL.split('\n')[0], /^# AGENTS\.md · 009/);
  const versiones = REAL.split('\n').filter((l) => /^>\s*v\d+\.\d+\b/.test(l));
  assert.ok(versiones.length >= 10, `solo ${versiones.length} líneas «> vX.Y»`);
});
