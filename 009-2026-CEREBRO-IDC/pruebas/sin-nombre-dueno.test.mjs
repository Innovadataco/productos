// Candado de 009: el nombre del dueño no aparece en NINGÚN archivo de 009 (repo público), ni en el
// contenido ni en el nombre de archivo o de carpeta. Sin excepciones: AGENTS.md también.
// Solo se omiten `.git` y `node_modules`, y SOLO en la raíz de lo recorrido (cuando son carpeta o archivo): a
// cualquier otra profundidad se recorren como cualquier nombre. Un enlace simbólico (u otro tipo que no sea
// archivo o carpeta), también uno llamado `.git` o `node_modules` y en la raíz, es un error: no se sigue y no se
// deja pasar.
// Cada texto pasa a NFKC, pierde los caracteres de formato (\p{Cf}: separadores de ancho cero, etc.) y se
// baja a minúsculas; el nombre se busca como subcadena. Así caen camelCase, mayúsculas, la forma larga,
// el ancho completo y el nombre partido con separadores invisibles.
// El nombre se arma por partes: este archivo no lo contiene. El informe muestra solo archivo:línea
// (la línea 0 es «el nombre del archivo o de la carpeta»), nunca el texto ni el nombre.
// LÍMITES declarados: no mira el historial de git; no ve el nombre partido por una concatenación en
// el código ni escrito con escapes `\u`; la búsqueda es por línea, así que no ve el nombre partido por un
// salto de línea; no ve homoglifos (letras de otro alfabeto que se parecen, p. ej. cirílico) porque NFKC no
// los unifica; y lee todo como utf8, así que no ve el nombre en otras codificaciones (p. ej. UTF-16) ni en
// binarios. Un `.git` o `node_modules` en la raíz que no se mira es un riesgo aceptado: lo cubre la regla de
// no commitear esas carpetas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ_009 = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const NOMBRE = ['Je', 'lk'].join('');
const MIN_ARCHIVOS = 200;

// ---- búsqueda ------------------------------------------------------------------------------------

const OMITIDAS_EN_LA_RAIZ = new Set(['.git', 'node_modules']);
const SALTO_DE_LINEA = /\r\n|[\n\r\p{Zl}\p{Zp}]/u;

const aTextoComparable = (texto) => texto.normalize('NFKC').replace(/\p{Cf}/gu, '').toLowerCase();
const lleva = (texto) => aTextoComparable(texto).includes(aTextoComparable(NOMBRE));

/**
 * Recorre `raiz` y devuelve `{ archivos, hallazgos }`. `archivos` son las rutas relativas (con «/») de los
 * archivos leídos; cada hallazgo es `{ ruta, linea, tipo }`: tipo `contenido` (línea 1..n), `nombre` (línea 0:
 * el nombre del archivo o de la carpeta) o `enlace` (enlace simbólico u otro tipo no permitido, línea 0).
 * Si la raíz no se puede leer, lanza: un candado que no puede mirar no da verde.
 */
export function buscarNombre(raiz) {
  const archivos = [];
  const hallazgos = [];
  const recorrer = (dir, prefijo) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (prefijo === '' && OMITIDAS_EN_LA_RAIZ.has(e.name) && (e.isDirectory() || e.isFile())) continue;
      const ruta = prefijo === '' ? e.name : `${prefijo}/${e.name}`;
      if (lleva(e.name)) hallazgos.push({ ruta, linea: 0, tipo: 'nombre' });
      if (e.isDirectory()) recorrer(path.join(dir, e.name), ruta);
      else if (e.isFile()) {
        archivos.push(ruta);
        fs.readFileSync(path.join(dir, e.name), 'utf8').split(SALTO_DE_LINEA).forEach((texto, i) => {
          if (lleva(texto)) hallazgos.push({ ruta, linea: i + 1, tipo: 'contenido' });
        });
      } else hallazgos.push({ ruta, linea: 0, tipo: 'enlace' });
    }
  };
  recorrer(raiz, '');
  return { archivos, hallazgos };
}

/** Líneas `archivo:línea` para el informe; los tramos de ruta que llevan el nombre se tapan. */
export function describir(hallazgos) {
  const tapar = (ruta) => ruta.split('/').map((t) => (lleva(t) ? '[tramo con el nombre]' : t)).join('/');
  return hallazgos.map((h) => `${tapar(h.ruta)}:${h.linea}${h.tipo === 'contenido' ? '' : ` (${h.tipo})`}`);
}

// ---- pruebas -------------------------------------------------------------------------------------

function conCarpeta(archivos, fn) {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'cerebro-candado-nombre-'));
  try {
    for (const [ruta, contenido] of Object.entries(archivos)) {
      const destino = path.join(raiz, ruta);
      fs.mkdirSync(path.dirname(destino), { recursive: true });
      fs.writeFileSync(destino, contenido);
    }
    return fn(raiz);
  } finally {
    fs.rmSync(raiz, { recursive: true, force: true });
  }
}

const ANCHO_COMPLETO = [...NOMBRE].map((c) => String.fromCodePoint(c.codePointAt(0) - 'A'.codePointAt(0) + 'Ａ'.codePointAt(0))).join('');
const CON_SEPARADOR = `${NOMBRE.slice(0, 2)}\u200B${NOMBRE.slice(2)}`;

test('el árbol real de 009 no contiene el nombre del dueño (archivo:línea de lo que quede)', () => {
  const r = buscarNombre(RAIZ_009);
  assert.equal(r.hallazgos.length, 0, `ocurrencias (archivo:línea):\n${describir(r.hallazgos).join('\n')}`);
});

test('anti verde vacío: recorre más de 200 archivos y AGENTS.md está entre ellos', () => {
  const r = buscarNombre(RAIZ_009);
  assert.ok(r.archivos.length > MIN_ARCHIVOS, `solo se recorrieron ${r.archivos.length} archivos`);
  assert.ok(r.archivos.includes('AGENTS.md'), 'AGENTS.md no fue recorrido');
});

const CASOS = [
  ['camelCase en un .mjs', { 'recolector/modulo.mjs': `export const x = 1;\nconst campo = 'decide${NOMBRE}';\n` }, 'recolector/modulo.mjs', 2],
  ['mayúsculas en un AGENTS.md', { 'AGENTS.md': `# t\n\n- orden de ${NOMBRE.toUpperCase()}\n` }, 'AGENTS.md', 3],
  ['forma larga con la inicial en mayúscula', { 'pruebas/a.test.mjs': `// ${NOMBRE}in dijo\n` }, 'pruebas/a.test.mjs', 1],
  ['separador de ancho cero', { 'sitio/app/x.mjs': `// ok\n// ${CON_SEPARADOR}\n` }, 'sitio/app/x.mjs', 2],
  ['ancho completo', { 'servidor/s.mjs': `// ${ANCHO_COMPLETO}\n` }, 'servidor/s.mjs', 1],
  ['en el nombre de un archivo', { [`pruebas/fixtures/${NOMBRE.toLowerCase()}.json`]: '{}\n' }, null, 0],
  ['en el nombre de una carpeta', { [`pruebas/${NOMBRE}/limpio.mjs`]: '// limpio\n' }, null, 0],
  ['en un archivo sin extensión', { LEEME: `uno\ndos\n${NOMBRE}\n` }, 'LEEME', 3],
  ['con salto de línea de Windows', { 'a.md': `uno\r\ndos\r\n${NOMBRE}\r\n` }, 'a.md', 3],
];

for (const [nombre, archivos, ruta, linea] of CASOS) {
  test(`mutación: ${nombre} salta`, () => {
    conCarpeta({ 'limpio.mjs': '// nada\n', ...archivos }, (raiz) => {
      const r = buscarNombre(raiz);
      assert.equal(r.hallazgos.length, 1, JSON.stringify(describir(r.hallazgos)));
      assert.equal(r.hallazgos[0].linea, linea);
      if (ruta !== null) assert.equal(r.hallazgos[0].ruta, ruta);
      assert.ok(r.hallazgos[0].ruta !== 'limpio.mjs');
    });
  });
}

test('un archivo limpio no salta, y .git y node_modules se omiten en la raíz', () => {
  conCarpeta({
    'AGENTS.md': '# limpio\n',
    'recolector/a.mjs': 'export const a = 1;\n',
    [`.git/${NOMBRE}.txt`]: NOMBRE,
    [`node_modules/p/${NOMBRE}.js`]: NOMBRE,
  }, (raiz) => {
    const r = buscarNombre(raiz);
    assert.deepEqual(r.hallazgos, []);
    assert.deepEqual([...r.archivos].sort(), ['AGENTS.md', 'recolector/a.mjs']);
  });
});

test('.git y node_modules solo se omiten en la raíz: dentro del árbol se recorren (carpeta o archivo con ese nombre)', () => {
  conCarpeta({
    'recolector/a.mjs': 'export const a = 1;\n',
    [`pruebas/node_modules/${NOMBRE}.js`]: '// limpio\n',
    'sitio/.git/x.txt': `uno\n${NOMBRE}\n`,
    'servidor/node_modules': `${NOMBRE}\n`,
    '.git': '// archivo en la raíz: se omite\n',
  }, (raiz) => {
    const r = buscarNombre(raiz);
    const vistos = r.hallazgos.map((h) => `${h.ruta}:${h.linea}:${h.tipo}`).sort();
    assert.deepEqual(vistos, [`pruebas/node_modules/${NOMBRE}.js:0:nombre`, 'servidor/node_modules:1:contenido', 'sitio/.git/x.txt:2:contenido']);
    for (const ruta of [`pruebas/node_modules/${NOMBRE}.js`, 'sitio/.git/x.txt', 'servidor/node_modules']) assert.ok(r.archivos.includes(ruta), ruta);
    assert.ok(!r.archivos.includes('.git'), 'el .git de la raíz sí se omite');
  });
});

test('un enlace simbólico llamado .git o node_modules es hallazgo `enlace`, en la raíz y dentro del árbol', () => {
  conCarpeta({ 'a.mjs': '// limpio\n', 'sub/b.mjs': '// limpio\n' }, (raiz) => {
    fs.symlinkSync(path.join(raiz, 'a.mjs'), path.join(raiz, 'sub', 'node_modules'));
    fs.symlinkSync(path.join(raiz, 'sub'), path.join(raiz, '.git'));
    const r = buscarNombre(raiz);
    assert.deepEqual(r.hallazgos.map((h) => `${h.ruta}:${h.tipo}`).sort(), ['.git:enlace', 'sub/node_modules:enlace']);
  });
});

test('un enlace simbólico es un error y no se sigue', () => {
  conCarpeta({ 'a.mjs': '// limpio\n' }, (raiz) => {
    fs.symlinkSync(path.join(raiz, 'a.mjs'), path.join(raiz, 'enlace.mjs'));
    const r = buscarNombre(raiz);
    assert.equal(r.hallazgos.length, 1);
    assert.equal(r.hallazgos[0].tipo, 'enlace');
    assert.equal(r.hallazgos[0].ruta, 'enlace.mjs');
  });
});

test('una carpeta que no se puede recorrer es un error y no un verde', () => {
  assert.throws(() => buscarNombre(path.join(os.tmpdir(), 'cerebro-no-existe-esta-raiz')));
});

test('el informe no imprime el nombre ni el texto de la línea', () => {
  const secreto = 'texto-privado-de-la-linea';
  const archivos = {
    'a.mjs': `// ${secreto} ${NOMBRE}\n`,
    [`${NOMBRE}/b.mjs`]: '// limpio\n',
    [`c/${NOMBRE.toLowerCase()}.json`]: '{}\n',
  };
  conCarpeta(archivos, (raiz) => {
    const salida = describir(buscarNombre(raiz).hallazgos).join('\n').toLowerCase();
    assert.ok(salida.includes('a.mjs:1'), salida);
    assert.ok(!salida.includes(secreto), 'el informe trae el texto de la línea');
    assert.ok(!salida.includes(NOMBRE.toLowerCase()), 'el informe trae el nombre');
  });
});
