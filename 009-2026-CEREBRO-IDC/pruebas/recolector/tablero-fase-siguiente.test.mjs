// Fuente TABLERO · `fase` (del COMIENZO de la celda Estado) y `siguiente` (del COMIENZO de la celda «Proximo hito»), de forma CERRADA: el monitor se sirve
// sin login, asi que nada de lo que siga en la celda puede salir. Cada valor se REARMA con el codigo (nunca se copia). Datos inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parsearTablero } from '../../recolector/fuente-tablero.mjs';
import { RE_FASE, RE_SIGUIENTE } from '../../sitio/esquema/monitor-esquema.mjs';
import { SEGUNDO_MS } from '../../recolector/constantes.mjs';

const AHORA = Date.parse('2027-03-09T18:00:00Z');
const CABECERA = '| Área | Iniciativa | Estado | Próximo hito | Fecha | Bloqueo | Ficha |\n| --- | --- | --- | --- | --- | --- | --- |\n';
const UN_MB = 1024 * 1024;
const TOPE_TIEMPO_MS = 5 * SEGUNDO_MS;
const fila = (estado, hito = '—') => parsearTablero(`${CABECERA}| IDC | [010] Vigía Social | ${estado} | ${hito} | — | — | x |`, { ahoraMs: AHORA })[0];
const faseDe = (celda) => fila(celda).fase;
const siguienteDe = (celda) => fila('En curso', celda).siguiente;

test('fase: las cinco formas completas, con cada letra de A a F, se publican rearmadas', () => {
  assert.equal(faseDe('Arranque'), 'Arranque');
  for (const l of ['A', 'B', 'C', 'D', 'E', 'F']) {
    assert.equal(faseDe(`Fase ${l}`), `Fase ${l}`);
    assert.equal(faseDe(`Fase ${l} en construcción`), `Fase ${l} en construcción`);
    assert.equal(faseDe(`Arranque · fase ${l}`), `Arranque · fase ${l}`);
    assert.equal(faseDe(`Arranque · fase ${l} en construcción`), `Arranque · fase ${l} en construcción`);
  }
});

test('fase: tolera mayusculas, minusculas y tildes de la entrada («Construccion»/«construccion»), pero siempre emite la forma cerrada', () => {
  assert.equal(faseDe('FASE A EN CONSTRUCCIÓN'), 'Fase A en construcción');
  assert.equal(faseDe('fase b en construccion'), 'Fase B en construcción');
  assert.equal(faseDe('Fase C En Construcción'), 'Fase C en construcción');
  assert.equal(faseDe('ARRANQUE · FASE D'), 'Arranque · fase D');
  assert.equal(faseDe('arranque · fase e en CONSTRUCCION'), 'Arranque · fase E en construcción');
  assert.equal(faseDe('**Arranque** · fase A'), 'Arranque · fase A', 'la negrita de markdown no cuenta');
  assert.equal(faseDe('Árranque · fásé a'), 'Arranque · fase A', 'las tildes de la entrada se toleran');
  assert.equal(faseDe('Fase a'), 'Fase A');
});

test('fase: lo que siga en la celda se ignora; «Fase A en construccion por Fulano» publica SOLO «Fase A en construcción»', () => {
  assert.equal(faseDe('Fase A en construcción por Fulano'), 'Fase A en construcción');
  assert.equal(faseDe('Arranque · fase A en construcción (Fulano de Tal, 07-03 09:40) · detalle'), 'Arranque · fase A en construcción');
  assert.equal(faseDe('Fase B · pagos por $9.876.543 a Fulano'), 'Fase B');
  assert.equal(faseDe('Arranque, luego en espera de /Users/fulano/privado.md'), 'Arranque');
  assert.equal(faseDe('Fase C: <script>alert(1)</script>'), 'Fase C');
  assert.equal(faseDe('Arranque · fase F en construcción.'), 'Arranque · fase F en construcción');
});

test('fase: exige limite de palabra («Fase Ab», «Arranque2», «Fase A1» no son formas validas) y la letra debe ser de A a F', () => {
  for (const celda of ['Fase Ab', 'Fase AB', 'Fase A1', 'Fase A_', 'Arranque2', 'Arranques', 'Arranque_', 'Fase G', 'Fase Z en construcción', 'Fase 1', 'Fase', 'Fase  ', 'Faseo A', 'Prefase A']) {
    assert.equal(faseDe(celda), null, celda);
  }
  assert.equal(faseDe('Fase A en construcciones'), 'Fase A', 'la forma corta es valida y lo que sigue se ignora');
  assert.equal(faseDe('Fase A en construcciónx'), 'Fase A');
  assert.equal(faseDe('Arranque · fase Z'), 'Arranque', 'la letra fuera de A-F deja solo «Arranque»');
  assert.equal(faseDe('Arranque · fase'), 'Arranque');
});

test('fase: si la celda abre con una fecha u otra cosa, es null; solo cuenta el COMIENZO', () => {
  for (const celda of ['07-03 09:40 · Fase A', '7-mar Arranque', 'En curso · Fase A', 'Sin Fase A', 'La fase A en construcción', 'Cerrada', 'En pausa (Fulano, 04-03)', '', '—', '~ Arranque', '(Arranque)', '- Fase A', 'Plan listo · Arranque · fase A']) {
    assert.equal(faseDe(celda), null, JSON.stringify(celda));
  }
});

test('fase: saltos de linea, tabuladores e invisibles de la celda no abren formas nuevas ni dejan pasar texto (la salida es solo una forma cerrada)', () => {
  assert.equal(faseDe('Fase A\u200b en\u200b construcción'), 'Fase A en construcción', 'los invisibles se quitan, como en toda celda');
  assert.equal(faseDe('Fase A\ten construcción'), 'Fase A en construcción');
  assert.equal(faseDe('Fase\u00a0A'), 'Fase A', 'un espacio duro es un espacio');
  assert.equal(faseDe('\u202eFase A'), 'Fase A', 'el invisible de direccion no desvia el comienzo');
  assert.equal(faseDe('Fase \u0391'), null, 'una alfa griega no es la letra A');
  assert.equal(faseDe('Fase \uff21'), null, 'la A de ancho completo no es la letra A');
  assert.equal(faseDe('F\u0430se A'), null, 'una a cirilica no es la letra a');
  assert.equal(faseDe('Fase A\r\nFase B'), 'Fase A', 'un salto de linea parte la fila de la tabla: lo que sigue ya no es la celda');
});

test('fase y siguiente: la salida SIEMPRE es una forma cerrada o null, para una lista de celdas hostiles', () => {
  const hostiles = [
    'Fase A en construcción por Fulano', '<img src=x onerror=alert(1)>', 'Fase A\n\nFulano', `Fase A${'\u0300'.repeat(200)}`, `Fase B ${'x'.repeat(UN_MB)}`, '\ud800Fase A', 'Fase A\x00',
    'Arranque · fase A en construcción · $1.234.567', 'PR 1 de la fase A /Users/x', '👾 Fase A', 'Fase 𝐀', '%00Fase A', '${fase}', 'Fase A | Fase B',
  ];
  for (const h of hostiles) {
    const f = fila(h, h);
    assert.ok(f.fase === null || RE_FASE.test(f.fase), JSON.stringify(h.slice(0, 40)));
    assert.ok(f.siguiente === null || RE_SIGUIENTE.test(f.siguiente), JSON.stringify(h.slice(0, 40)));
  }
});

test('fase: una celda de 1 MB se resuelve sin colgarse y sin sacar nada fuera de la forma cerrada', () => {
  const grande = 'x'.repeat(UN_MB);
  for (const celda of [grande, `Fase A en construcción ${grande}`, `Arranque · fase B ${grande}`, ` ${grande}`, `${'Fase A '.repeat(UN_MB / 8)}`]) {
    const t0 = Date.now();
    const f = fila(celda, celda);
    assert.ok(Date.now() - t0 < TOPE_TIEMPO_MS, 'sin colgarse');
    assert.ok(f.fase === null || RE_FASE.test(f.fase));
    assert.ok(f.siguiente === null || RE_SIGUIENTE.test(f.siguiente));
  }
});

// ---- siguiente ----
test('siguiente: «PR n» y «PR n de la fase X» (n de 1 a 9999, X de A a F), rearmados', () => {
  assert.equal(siguienteDe('PR 1'), 'PR 1');
  assert.equal(siguienteDe('PR 4821'), 'PR 4821');
  assert.equal(siguienteDe('PR 9999'), 'PR 9999');
  assert.equal(siguienteDe('PR 1 de la fase A'), 'PR 1 de la fase A');
  assert.equal(siguienteDe('PR 12 de la fase F'), 'PR 12 de la fase F');
  for (const l of ['A', 'B', 'C', 'D', 'E', 'F']) assert.equal(siguienteDe(`PR 3 de la fase ${l}`), `PR 3 de la fase ${l}`);
});

test('siguiente: tolera mayusculas y negrita de la entrada y siempre emite «PR n de la fase X» con la letra en mayuscula', () => {
  assert.equal(siguienteDe('pr 2 DE LA FASE b'), 'PR 2 de la fase B');
  assert.equal(siguienteDe('**PR 2** de la fase C'), 'PR 2 de la fase C');
  assert.equal(siguienteDe('Pr 7'), 'PR 7');
  assert.equal(siguienteDe('PR  5   de  la   fase  D'), 'PR 5 de la fase D', 'los espacios repetidos ya vienen colapsados de la celda');
});

test('siguiente: lo que siga se ignora; fuera de las formas cerradas, null', () => {
  assert.equal(siguienteDe('PR 1 de la fase A por Fulano'), 'PR 1 de la fase A');
  assert.equal(siguienteDe('PR 2 (revisión de Fulano, 07-03)'), 'PR 2');
  assert.equal(siguienteDe('PR 3 · $9.876.543'), 'PR 3');
  assert.equal(siguienteDe('PR 3 de la fase G'), 'PR 3', 'la letra fuera de A-F deja la forma corta');
  for (const celda of ['PR 0', 'PR 00', 'PR 01', 'PR 10000', 'PR 99999', 'PR', 'PR n', 'PR -1', 'PR #4', 'PR1', 'PRs 1', 'Siguiente: PR 1', '07-03 · PR 1', 'Merge del PR 1', 'En revisión PR 1', '', '—', 'PR １', 'PR \u0661', '<b>PR 1</b>']) {
    assert.equal(siguienteDe(celda), null, JSON.stringify(celda));
  }
  assert.equal(siguienteDe('PR 1.5'), 'PR 1', 'el punto es limite de palabra: la forma corta vale y lo que sigue se ignora');
  assert.equal(siguienteDe('PR 12345'), null, 'cinco cifras seguidas: sin limite de palabra, no es una forma valida');
});

test('siguiente: sin la columna «Proximo hito» es null; la columna se reconoce con y sin tilde y en cualquier lugar de la cabecera', () => {
  const sin = parsearTablero('| Área | Iniciativa | Estado | Fecha |\n| --- | --- | --- | --- |\n| IDC | [009] Cerebro inventado | Fase A | 5-ene |', { ahoraMs: AHORA })[0];
  assert.equal(sin.siguiente, null);
  assert.equal(sin.fase, 'Fase A');
  const otro = parsearTablero('| Iniciativa | Proximo hito | Área | Estado |\n| --- | --- | --- | --- |\n| [009] Cerebro inventado | PR 6 de la fase B | IDC | Arranque · fase B |', { ahoraMs: AHORA })[0];
  assert.deepEqual([otro.siguiente, otro.fase], ['PR 6 de la fase B', 'Arranque · fase B']);
});

test('fase y siguiente no tocan el estado, la fecha ni el hito de la fila (conducta de siempre)', () => {
  const f = fila('Arranque · fase A en construcción · 07-03 09:40', 'PR 1 de la fase A');
  assert.equal(f.estado, 'EN_CURSO');
  assert.equal(f.fecha, '2027-03-07');
  assert.equal(f.hito, null);
  assert.equal(f.fase, 'Arranque · fase A en construcción');
  assert.equal(f.siguiente, 'PR 1 de la fase A');
});

test('el TABLERO inventado de [010] da la fila esperada y el parser no deja en la fila ninguna otra copia del texto de las celdas', () => {
  const f = fila('Arranque · fase A en construcción · Fulano revisa los $9.876.543 en /Users/x', 'PR 1 de la fase A · Fulano');
  const vista = JSON.stringify(f);
  for (const prohibido of ['Fulano', '9.876.543', '/Users', 'revisa']) assert.equal(vista.includes(prohibido), false, prohibido);
  assert.deepEqual([f.fase, f.siguiente], ['Arranque · fase A en construcción', 'PR 1 de la fase A']);
});

// ---- el TABLERO real abre las celdas con la forma cerrada y sigue con flechas, parentesis y mas texto (texto INVENTADO aqui) ----

test('siguiente: «PR 3 de la fase A (texto inventado entre parentesis) → fase B texto…» publica exactamente «PR 3 de la fase A»', () => {
  assert.equal(siguienteDe('PR 3 de la fase A (texto inventado entre paréntesis) → fase B texto inventado, otra frase'), 'PR 3 de la fase A');
  assert.equal(siguienteDe('PR 3 de la fase A(sin espacio) → fase B'), 'PR 3 de la fase A');
  assert.equal(siguienteDe('PR 12 → fase C: texto inventado'), 'PR 12');
  assert.equal(siguienteDe('pr 3 de la fase a (Fulano) → fase b'), 'PR 3 de la fase A');
  const sale = siguienteDe('PR 3 de la fase A (texto inventado con $9.876.543 y /ruta/inventada/x.md) → fase B <b>x</b>');
  assert.equal(sale, 'PR 3 de la fase A');
  assert.match(sale, RE_SIGUIENTE);
});

test('fase: «Arranque · fase A en construcción (texto inventado)…» publica exactamente «Arranque · fase A en construcción»', () => {
  assert.equal(faseDe('Arranque · fase A en construcción (texto inventado entre paréntesis) → fase B texto inventado'), 'Arranque · fase A en construcción');
  assert.equal(faseDe('Arranque · fase A en construcción(sin espacio) · detalle'), 'Arranque · fase A en construcción');
  assert.equal(faseDe('Arranque · fase A (texto inventado) → fase B'), 'Arranque · fase A');
  const sale = faseDe('Arranque · fase A en construcción (texto inventado con $9.876.543) → fase B');
  assert.equal(sale, 'Arranque · fase A en construcción');
  assert.match(sale, RE_FASE);
});
