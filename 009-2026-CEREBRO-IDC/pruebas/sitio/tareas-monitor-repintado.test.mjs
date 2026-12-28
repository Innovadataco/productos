// @ts-check
/**
 * monitor-5 · las cajas de las tareas programadas se repintan al llegar un monitor nuevo: si la foto llega ANTES que monitor.json, la caja
 * sale «sin dato» y debe pasar a «OK · última hh:mm» en cuanto el monitor llega, sin esperar al siguiente ciclo de la foto (60 s). Lo mismo
 * al revés: si el monitor se cae, la caja vuelve a «sin dato». El cableado es el de `principal.mjs`: almacén → `ciclo.repintar`. Datos inventados.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { crearAlmacenProgramadas, TAREAS_MONITOR } from '../../sitio/app/tareas-monitor.mjs';
import { iniciarCiclo } from '../../sitio/app/ciclo.mjs';
import { iniciarTokens } from '../../sitio/app/tokens-app.mjs';
import { crearDocFalso } from './doc-falso.mjs';

const MONITOR = readFileSync(new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');
const FOTO_PAGINA = readFileSync(new URL('./foto-pagina.ficticio.json', import.meta.url), 'utf8');
const PRINCIPAL = readFileSync(new URL('../../sitio/app/principal.mjs', import.meta.url), 'utf8');
const AHORA = Date.UTC(2026, 11, 17, 15, 22, 0);
const OK_ULTIMA = /OK · última 07:03/;
const FILA = Object.freeze({ nombre: TAREAS_MONITOR.parte_diario[0], cron: '3 7 * * 1-5', activa: true, ultima: '2026-12-17T07:03:00-05:00', proxima: '2026-12-18T07:03:00-05:00', estado: 'OK' });

const ceder = () => new Promise((ok) => { setImmediate(ok); });
const cederVarias = async () => { for (let i = 0; i < 20; i += 1) await ceder(); };
const respuesta = (/** @type {string} */ cuerpo, /** @type {boolean} */ ok = true) => ({ ok, status: ok ? 200 : 500, headers: { get: () => null }, text: async () => cuerpo });

/** Monta la página como `principal.mjs`: ciclo de la foto + panel de tokens, unidos por el almacén de `programadas`. */
function montar(/** @type {{monitor: () => Promise<any>, cablear?: boolean}} */ { monitor, cablear = true }) {
  const dom = crearDocFalso();
  /** @type {{repintar: () => void} | null} */
  let ciclo = null;
  const programadas = crearAlmacenProgramadas(() => { if (cablear) ciclo?.repintar(); });
  ciclo = iniciarCiclo({
    doc: dom.doc, pedir: async () => new Response(FOTO_PAGINA, { status: 200 }), validar: (t) => ({ ok: true, foto: JSON.parse(t) }), ahora: () => AHORA,
    programar: () => () => {}, unaVez: () => () => {}, programadas: programadas.leer,
  });
  const tokens = iniciarTokens({ doc: dom.doc, pedir: monitor, unaVez: () => () => {}, alProgramadas: programadas.poner });
  return { dom, ciclo, tokens, programadas, texto: () => dom.escrituras.join('\n') };
}

test('foto primero, monitor después: la caja sale «sin dato» y pasa a «OK · última hh:mm» al llegar el monitor, sin otro ciclo de la foto', async () => {
  /** @type {(r: any) => void} */
  let soltar = () => {};
  const llega = new Promise((ok) => { soltar = ok; });
  const p = montar({ monitor: () => llega });
  await cederVarias();
  assert.equal(OK_ULTIMA.test(p.texto()), false, 'con el monitor sin llegar no hay corrida');
  assert.match(p.texto(), /sin dato/);
  const antes = p.dom.escrituras.length;
  soltar(respuesta(MONITOR));
  await p.tokens.ciclo.espera();
  await cederVarias();
  assert.match(p.dom.escrituras.slice(antes).join('\n'), OK_ULTIMA, 'la caja se repintó con la corrida al llegar el monitor');
  p.ciclo.detener(); p.tokens.detener();
});

test('si el monitor se cae después de haber llegado, la caja vuelve a «sin dato» sin esperar a la foto', async () => {
  /** Cuántas veces se escribió «sin dato» (a secas, como la línea 2 de una caja o del panel de tokens) tras caerse el monitor. */
  const escriturasTrasCaer = async (/** @type {boolean} */ cablear) => {
    let cae = false;
    const p = montar({ monitor: async () => respuesta(cae ? '' : MONITOR, !cae), cablear });
    await p.tokens.ciclo.espera();
    await cederVarias();
    assert.match(p.texto(), OK_ULTIMA);
    cae = true;
    const antes = p.dom.escrituras.length;
    await p.tokens.ciclo.leer();
    await cederVarias();
    p.ciclo.detener(); p.tokens.detener();
    return p.dom.escrituras.slice(antes).filter((t) => t === 'sin dato').length;
  };
  const conRepintado = await escriturasTrasCaer(true);
  const sinRepintado = await escriturasTrasCaer(false);
  assert.ok(conRepintado > sinRepintado, `la caja se reescribió «sin dato» al caerse el monitor (${conRepintado} contra ${sinRepintado} sin repintado)`);
});

test('almacén: avisa solo cuando el contenido cambia (la misma lista de nuevo no repinta), y también al pasar a null', () => {
  const avisos = /** @type {number[]} */ ([]);
  const a = crearAlmacenProgramadas(() => avisos.push(avisos.length));
  a.poner([FILA]);
  a.poner([{ ...FILA }]);
  assert.equal(avisos.length, 1, 'mismo contenido, un solo aviso');
  a.poner([{ ...FILA, estado: 'FALLO' }]);
  assert.equal(avisos.length, 2);
  a.poner(null);
  assert.equal(avisos.length, 3);
  a.poner(/** @type {any} */ ('no es lista'));
  assert.equal(avisos.length, 3, 'null otra vez no cambia nada');
  assert.equal(crearAlmacenProgramadas().poner([FILA]), undefined, 'sin callback no lanza');
});

test('un aviso que lanza no rompe el almacén: la lista nueva queda guardada', () => {
  const a = crearAlmacenProgramadas(() => { throw new Error('el repintado falló'); });
  assert.doesNotThrow(() => a.poner([FILA]));
  assert.equal(a.leer()?.length, 1);
});

test('principal.mjs une el almacén con el repintado del ciclo (cableado real)', () => {
  assert.match(PRINCIPAL, /crearAlmacenProgramadas\(\s*\(\)\s*=>[^)]*repintar/);
  assert.match(PRINCIPAL, /ciclo\s*=\s*iniciarCiclo\(/);
});
