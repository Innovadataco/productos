// Union envio/recepcion con el formato real (avisos pegados a la recepcion, roles deducidos, varios receptores).
// Los mensajes ya no llevan texto (privacidad): lo que se prueba es que la flecha sale UNA vez y que `quitarAvisos`
// deja el cuerpo exacto (el emparejamiento depende de eso). Todo inventado: ids, sesiones, direcciones y textos no existen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { estadoInicial, aplicarLineas, contenidoDe } from '../../recolector/sesiones-incremental.mjs';
import { asistente, enviar, usuario } from './apoyo/transcripcion.mjs';
import { quitarAvisos } from '../../recolector/avisos-entrantes.mjs';

const AHORA = Date.parse('2026-12-17T15:20:00Z');
const MIN = 60 * 1000;
const SEG = 1000;
const ROLES = new Map([['s-lider', 'lider'], ['s-fab', 'fabrica_cerebro'], ['s-fab2', 'fabrica_pi']]);
const AVISO_ETIQUETA = '<artifact-content-authored-by-others/>';
const AVISO_FRASE = 'This came from another Claude session — not typed by your user, but very likely working on their behalf. Inventado.';
const ATRIBUTOS = 'from="uds:/tmp/cc-socks/7.sock" from-session="local_inventada01" from-name="Líder de Fábrica"';
const CUERPO = 'Encargo inventado\nsegunda linea del encargo';

const correr = (lineas, { estado = estadoInicial(), roles = ROLES, carpeta = null } = {}) => aplicarLineas(estado, lineas, { ahoraMs: AHORA, carpeta });
const ver = (estado, roles = ROLES) => contenidoDe(estado, { roles, ahoraMs: AHORA }).mensajes;
const recibido = (sesion, ms, interior, fuera = '', atributos = ATRIBUTOS) => usuario(
  sesion, ms, `<cross-session-message ${atributos}>${interior}</cross-session-message>${fuera}`,
);
const envio = (ms, para = 'Fábrica Cerebro', cuerpo = CUERPO, idUso = 'toolu_a1') => asistente('s-lider', ms, [
  { type: 'tool_use', id: idUso, name: 'SendMessage', input: { to: para, message: cuerpo, summary: 'resumen inventado' } },
]);
const sinFuga = (mensajes) => {
  const crudo = JSON.stringify(mensajes);
  for (const prohibido of ['artifact-content', 'came from another', 'local_', 'uds:', 'cc-socks']) assert.ok(!crudo.includes(prohibido), prohibido);
};

test('causa 1: aviso de etiqueta DENTRO del tag tras el cuerpo: una sola flecha, sin el aviso en la foto', () => {
  const m = ver(correr([envio(AHORA - 5 * MIN), recibido('s-fab', AHORA - 5 * MIN + 3 * SEG, `${CUERPO}\n${AVISO_ETIQUETA}`)]));
  assert.equal(m.length, 1);
  assert.deepEqual([m[0].de, m[0].para], ['lider', 'fabrica_cerebro']);
  assert.deepEqual(Object.keys(m[0]).sort(), ['de', 'ms', 'para', 'para_nombre', 'tipo']);
  assert.equal(quitarAvisos(`${CUERPO}\n${AVISO_ETIQUETA}`), CUERPO);
  sinFuga(m);
});

test('causa 1: parrafo «This came from another Claude session…» dentro del tag: una sola flecha', () => {
  const m = ver(correr([envio(AHORA - 5 * MIN), recibido('s-fab', AHORA - 5 * MIN + 2 * SEG, `${CUERPO}\n\n${AVISO_FRASE}\nSegunda frase del aviso.`)]));
  assert.equal(m.length, 1);
  assert.equal(quitarAvisos(`${CUERPO}\n\n${AVISO_FRASE}\nSegunda frase del aviso.`), CUERPO);
  sinFuga(m);
});

test('causa 1: aviso y frase FUERA del tag, en el mismo bloque de texto: una sola flecha', () => {
  const m = ver(correr([envio(AHORA - 5 * MIN), recibido('s-fab', AHORA - 5 * MIN, CUERPO, `\n${AVISO_ETIQUETA}\n${AVISO_FRASE}`)]));
  assert.equal(m.length, 1);
  sinFuga(m);
});

test('causa 1: el cuerpo que menciona la frase en medio de una linea no se corta', () => {
  const cuerpo = `Linea uno\nel aviso dice: ${AVISO_FRASE.slice(0, 40)} y sigue`;
  const m = ver(correr([envio(AHORA - 5 * MIN, 'Fábrica Cerebro', cuerpo), recibido('s-fab', AHORA - 5 * MIN, `${cuerpo}\n${AVISO_ETIQUETA}`)]));
  assert.equal(m.length, 1);
  assert.equal(quitarAvisos(`${cuerpo}\n${AVISO_ETIQUETA}`), cuerpo, 'el cuerpo que cita la frase en medio de una linea no se corta');
});

const FRASE_INICIAL = 'This came from another Claude session';
const TEXTO_LARGO = 'Texto inventado del usuario que sigue. '.repeat(20);

test('aviso: la frase al inicio de una linea intermedia seguida de texto largo conserva todo el texto', () => {
  const cuerpo = `Linea uno\n${FRASE_INICIAL} dijo algo\n${TEXTO_LARGO}final`;
  const m = ver(correr([envio(AHORA - 5 * MIN, 'Fábrica Cerebro', cuerpo), recibido('s-fab', AHORA - 5 * MIN + 2 * SEG, cuerpo)]));
  assert.equal(m.length, 1);
  const conservado = quitarAvisos(cuerpo);
  assert.ok(conservado.includes('final'));
  assert.ok(conservado.includes('dijo algo'));
});

test('aviso: el aviso real completo al final sigue descartandose', () => {
  const m = ver(correr([envio(AHORA - 5 * MIN), recibido('s-fab', AHORA - 5 * MIN + 2 * SEG, `${CUERPO}\n${AVISO_FRASE}`)]));
  assert.equal(m.length, 1);
  assert.equal(quitarAvisos(`${CUERPO}\n${AVISO_FRASE}`), CUERPO);
});

test('aviso: la frase como inicio absoluto con texto de usuario despues no deja el cuerpo vacio', () => {
  const cuerpo = `${FRASE_INICIAL} dijo algo\n\n${TEXTO_LARGO}final`;
  const m = ver(correr([recibido('s-fab', AHORA - MIN, cuerpo)]));
  assert.equal(m.length, 1);
  assert.ok(quitarAvisos(cuerpo).includes('final'));
});

test('causa 1: una recepcion cuyo unico contenido es el aviso no es un mensaje', () => {
  const m = ver(correr([recibido('s-fab', AHORA - MIN, AVISO_ETIQUETA)]));
  assert.equal(m.length, 0);
});

test('causa 2: la sesion emisora sin ROL cuyo rol se deduce de su carpeta no contradice el from-name del Lider', () => {
  const estado = correr([envio(AHORA - 5 * MIN)], { carpeta: '-Users-x-cerebro-productos' });
  const todo = correr([recibido('s-fab', AHORA - 5 * MIN + 3 * SEG, CUERPO, '', ATRIBUTOS.replace('Líder de Fábrica', 'Líder Fabrica [ab12]'))], { estado });
  const m = ver(todo, new Map([['s-fab', 'fabrica_cerebro']]));
  assert.equal(m.length, 1, 'una flecha, no envio + recepcion sueltos');
  assert.equal(m[0].de, 'lider');
});

test('causa 2: una contradiccion entre roles FIRMES (lineas ROL) sigue impidiendo la union', () => {
  const m = ver(correr([envio(AHORA - 5 * MIN, 'Fábrica Cerebro'), recibido('s-fab2', AHORA - 5 * MIN, CUERPO)]));
  assert.equal(m.length, 2);
});

test('causas 3 y 5: envio y recepcion en carpetas y corridas distintas se unen', () => {
  const uno = correr([envio(AHORA - 5 * MIN)], { carpeta: '-Users-x-uno' });
  const dos = correr([recibido('s-fab', AHORA - 5 * MIN + 4 * SEG, `${CUERPO}\n${AVISO_ETIQUETA}`)], { estado: uno, carpeta: '-Users-x-otra' });
  assert.equal(ver(dos).length, 1);
});

test('causa 4: destino por direccion, id local_ o nombre sin rol se une con la recepcion de un receptor con rol', () => {
  for (const para of ['uds:/tmp/cc-socks/9.sock', 'local_inventada02', 'Nadie Conocido']) {
    const m = ver(correr([envio(AHORA - 5 * MIN, para), recibido('s-fab', AHORA - 5 * MIN + 2 * SEG, `${CUERPO}\n${AVISO_ETIQUETA}`)]));
    assert.equal(m.length, 1, para);
    assert.equal(m[0].para, 'fabrica_cerebro');
    sinFuga(m);
  }
});

test('causa 6: tres recepciones del mismo receptor (con y sin aviso, a 10 s o menos) son una flecha', () => {
  const m = ver(correr([
    envio(AHORA - 5 * MIN),
    recibido('s-fab', AHORA - 5 * MIN + 1 * SEG, `${CUERPO}\n${AVISO_ETIQUETA}`),
    recibido('s-fab', AHORA - 5 * MIN + 4 * SEG, CUERPO),
    recibido('s-fab', AHORA - 5 * MIN + 8 * SEG, `${CUERPO}\n\n${AVISO_FRASE}`),
  ]));
  assert.equal(m.length, 1);
});

test('causa 6: el mismo cuerpo a dos receptores son dos flechas, una por receptor', () => {
  const m = ver(correr([
    envio(AHORA - 5 * MIN, 'Fábrica Cerebro', CUERPO, 'toolu_a1'), envio(AHORA - 5 * MIN, 'Fábrica PI', CUERPO, 'toolu_a2'),
    recibido('s-fab', AHORA - 5 * MIN + 2 * SEG, `${CUERPO}\n${AVISO_ETIQUETA}`), recibido('s-fab2', AHORA - 5 * MIN + 3 * SEG, `${CUERPO}\n${AVISO_ETIQUETA}`),
  ]));
  assert.equal(m.length, 2);
  assert.deepEqual(m.map((x) => x.para).sort(), ['fabrica_cerebro', 'fabrica_pi']);
});

test('causa 6: dos mensajes iguales de verdad (ids distintos, separados mas que la ventana) siguen siendo dos', () => {
  const m = ver(correr([
    envio(AHORA - 60 * MIN, 'Fábrica Cerebro', CUERPO, 'toolu_a1'), recibido('s-fab', AHORA - 60 * MIN + 2 * SEG, `${CUERPO}\n${AVISO_ETIQUETA}`),
    envio(AHORA - 20 * MIN, 'Fábrica Cerebro', CUERPO, 'toolu_a2'), recibido('s-fab', AHORA - 20 * MIN + 2 * SEG, `${CUERPO}\n${AVISO_ETIQUETA}`),
  ]));
  assert.equal(m.length, 2);
});
