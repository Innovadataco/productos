// cerebro-mascaras: corrida completa. La foto SERIALIZADA no lleva direcciones, ids de sesion ni UUID. El texto de los
// mensajes entre sesiones ya no sale ni se guarda (privacidad): las mascaras se prueban con commits y ultima accion.
// Todo inventado, en carpetas temporales.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { recolectar, dependenciasReales } from '../../recolector/recolectar.mjs';
import { crearGit } from '../../recolector/git.mjs';
import { MINUTO_MS } from '../../recolector/constantes.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { entorno } from './apoyo/repo-git.mjs';
import { validarFoto as simulado } from './apoyo/validar-simulado.mjs';
import { montarEscenario, AHORA } from './apoyo/escenario.mjs';
import { asistente, herramienta, entranteCon, texto } from './apoyo/transcripcion.mjs';

const git = crearGit({ entorno: entorno(AHORA) });
const UUID = '12345678-1234-4123-8123-123456789abc';
const SHA12 = 'abcdef012345';
const SHA40 = 'abcdef0123456789abcdef0123456789abcdef01';
const DOMINIO = 'org-inventada.example';
const ROL_LOG = ['2027-01-15 09:00:00 ROL s-lid lider', '2027-01-15 09:00:00 ROL s-fab fabrica_cerebro'];
const RE_DIR = /uds:|cc-socks/i;
const RE_SESION = /local_[0-9a-z_-]{6}/i;
const RE_UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

const FORMAS = [
  'uds:/tmp/cc-socks/12345.sock', 'UDS:/TMP/CC-SOCKS/54321.SOCK', '"uds:/tmp/cc-socks/12345.sock"', '{"to":"uds:/tmp/cc-socks/12345.sock"}',
  'xuds:/tmp/cc-socks/1.sock', '/tmp/cc-socks/abc.sock', 'local_inventado01', 'LOCAL_ABCDEF', '"local_abcdef"', '(local_abcdef)', 'xlocal_abcdef',
  UUID, UUID.toUpperCase(), `"${UUID}"`, `{"id":"${UUID}"}`, `(${UUID})`,
];
const CRUDO = `uno ${FORMAS.join(' | ')} fin ${SHA12} ${SHA40} ${DOMINIO}`;
const MULTILINEA = `${CRUDO}\nsegunda uds:/tmp/cc-socks/12345.sock\n  tercera local_abcdef y ${UUID}`;
const LARGO_ID = `${'x'.repeat(285)} local_abcdef123456 ${'x'.repeat(10)}`;
const LARGO_SOCKET = `${'y'.repeat(280)} uds:/tmp/cc-socks/12345.sock ${'y'.repeat(10)}`;

const escenario = (d) => montarEscenario(d, {
  sesionesLog: ROL_LOG,
  commitsCodigo: [
    { archivos: { '009-2026-CEREBRO-IDC/a.txt': 'a' }, ms: AHORA - 3 * MINUTO_MS, mensaje: `feat: ${FORMAS[0]} ${UUID} ${SHA12} ${SHA40} ${DOMINIO}` },
    { archivos: { '009-2026-CEREBRO-IDC/b.txt': 'b' }, ms: AHORA - 3 * MINUTO_MS - 1000, mensaje: `fix: ${FORMAS[6]} ${FORMAS[8]} local_abcdef y ${UUID}` },
  ],
  transcripciones: [
    {
      id: 's-lid', edadMin: 1,
      lineas: [
        asistente('s-lid', AHORA - 6 * MINUTO_MS, [herramienta('SendMessage', { to: 'Líder Fabrica [a1b2c3]', message: MULTILINEA, summary: CRUDO })]),
        asistente('s-lid', AHORA - 5 * MINUTO_MS, [herramienta('SendMessage', { to: 'Fábrica Cerebro', message: LARGO_ID, summary: LARGO_ID })]),
        asistente('s-lid', AHORA - 4 * MINUTO_MS, [herramienta('SendMessage', { to: 'Fábrica Cerebro', message: LARGO_SOCKET, summary: LARGO_SOCKET })]),
        asistente('s-lid', AHORA - 3 * MINUTO_MS, [texto(`mirando ${CRUDO}`)]),
      ],
    },
    {
      id: 's-fab', edadMin: 1,
      lineas: [entranteCon('s-fab', AHORA - 2 * MINUTO_MS, MULTILINEA, { from: 'uds:/tmp/cc-socks/12345.sock', 'from-session': 'local_abcdef', 'from-name': 'Líder de Fábrica' })],
    },
  ],
});

async function correr(esc, ahoraMs = esc.ahoraMs) {
  const original = process.stderr.write;
  process.stderr.write = (c, ...resto) => (typeof resto.at(-1) === 'function' ? resto.at(-1)() : true);
  try {
    const deps = dependenciasReales({ config: esc.config, validarFoto: simulado, git });
    return await recolectar({ config: esc.config, ahoraMs, deps });
  } finally {
    process.stderr.write = original;
  }
}
const leerFoto = (esc) => fs.readFileSync(path.join(esc.rutas.entrega, 'foto.json'), 'utf8');

function limpia(serializada) {
  assert.doesNotMatch(serializada, RE_DIR, 'direccion');
  assert.doesNotMatch(serializada, RE_SESION, 'id de sesion');
  assert.doesNotMatch(serializada, RE_UUID, 'UUID');
}

test('mascaras-corrida: la foto serializada no trae direcciones, ids ni UUID, trae las marcas y respeta dominio y sha', async () => {
  await conTemporal(async (d) => {
    const esc = await escenario(d);
    assert.equal((await correr(esc)).ok, true);
    assert.equal((await correr(esc, AHORA + MINUTO_MS)).ok, true);
    const s = leerFoto(esc);
    limpia(s);
    for (const marca of ['[dirección]', '[sesión]', '[conector]']) assert.ok(s.includes(marca), marca);
    for (const intacto of [DOMINIO, SHA12, SHA40]) assert.ok(s.includes(intacto), intacto);
    const f = JSON.parse(s);
    const tipos = new Set(f.eventos.map((e) => e.tipo));
    for (const t of ['SESION_MSG', 'SESION', 'COMMIT']) assert.ok(tipos.has(t), t);
    for (const m of f.eventos.filter((e) => e.tipo === 'SESION_MSG')) assert.deepEqual([m.texto, m.detalle], [null, null]);
    assert.ok(f.eventos.some((e) => e.detalle !== null && e.detalle.includes('\n')), 'un detalle de varias lineas');
  });
});

test('mascaras-corrida: el para_nombre de un enviado a un rol es el nombre canonico', async () => {
  await conTemporal(async (d) => {
    const esc = await escenario(d);
    assert.equal((await correr(esc)).ok, true);
    const msgs = JSON.parse(leerFoto(esc)).eventos.filter((e) => e.tipo === 'SESION_MSG' && e.de === 'lider' && e.para === 'lider');
    assert.ok(msgs.length > 0, 'hay un mensaje a lider');
    for (const m of msgs) assert.equal(m.para_nombre, 'Líder de Fábrica');
    assert.equal(leerFoto(esc).includes('a1b2c3'), false);
  });
});

test('mascaras-corrida: un sesiones.json de la version vieja (con el texto de los mensajes) se descarta y el estado nuevo no guarda texto', async () => {
  await conTemporal(async (d) => {
    const esc = await escenario(d);
    assert.equal((await correr(esc)).ok, true);
    const ruta = path.join(esc.rutas.estado, 'sesiones.json');
    const g = JSON.parse(fs.readFileSync(ruta, 'utf8'));
    assert.ok(g.mensajes.length > 0);
    const viejo = { ...g, version: 2, mensajes: g.mensajes.map(({ clave, largo, prefijos, ...m }) => ({ ...m, texto: `texto-viejo ${CRUDO}`, resumen: `resumen-viejo ${CRUDO}` })) };
    fs.writeFileSync(ruta, JSON.stringify(viejo), { mode: 0o600 });
    fs.rmSync(path.join(esc.rutas.entrega, 'foto.json'));
    assert.equal((await correr(esc, AHORA + MINUTO_MS)).ok, true);
    limpia(leerFoto(esc));
    const nuevo = fs.readFileSync(ruta, 'utf8');
    for (const prohibido of ['texto-viejo', 'resumen-viejo']) assert.equal(nuevo.includes(prohibido), false, prohibido);
    const guardados = JSON.stringify(JSON.parse(nuevo).mensajes);
    for (const prohibido of ['segunda uds', 'tercera', 'xxxxxxxx', ' | ', 'texto-viejo']) assert.equal(guardados.includes(prohibido), false, prohibido);
    assert.equal(JSON.parse(nuevo).version, 3);
  });
});

// El tope de 300 de la lectura corta el resumen y la ultima accion DENTRO de un UUID y de un local_: el fragmento
// queda al final del texto y la foto no lo lleva.
const CORTA_UUID = `${'r'.repeat(280)} ${UUID}`;
const CORTA_SESION = `${'s'.repeat(290)} local_abcdef123456`;
const FRAGMENTO_SESION = /local_[0-9a-z_-]+…?"/i;
const FRAGMENTO_UUID = /[0-9a-f]{8}-[0-9a-f-]*…?"/i;

test('mascaras-corrida: un asunto de commit y una accion cortados por la lectura dentro de un UUID o de un local_ no dejan fragmento en la foto', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d, {
      sesionesLog: ROL_LOG,
      transcripciones: [{
        id: 's-lid', edadMin: 1,
        lineas: [
          asistente('s-lid', AHORA - 4 * MINUTO_MS, [herramienta('SendMessage', { to: 'Fábrica Cerebro', message: CORTA_UUID, summary: CORTA_UUID })]),
          asistente('s-lid', AHORA - 3 * MINUTO_MS, [herramienta('SendMessage', { to: 'Fábrica Cerebro', message: CORTA_SESION, summary: CORTA_SESION })]),
          asistente('s-lid', AHORA - 2 * MINUTO_MS, [texto(CORTA_SESION)]),
          asistente('s-lid', AHORA - MINUTO_MS, [texto(CORTA_UUID)]),
        ],
      }],
      commitsCodigo: [{ archivos: { '009-2026-CEREBRO-IDC/c.txt': 'c' }, ms: AHORA - 5 * MINUTO_MS, mensaje: CORTA_SESION }],
    });
    assert.equal((await correr(esc)).ok, true);
    const s = leerFoto(esc);
    const f = JSON.parse(s);
    assert.ok(f.eventos.some((e) => e.texto !== null && e.texto.includes('[conector]')), 'la ultima accion cortada en el UUID sale con la marca');
    assert.ok(f.eventos.some((e) => e.texto !== null && e.texto.includes('[sesión]')), 'el asunto cortado en el local_ sale con la marca');
    assert.doesNotMatch(s, FRAGMENTO_SESION, 'local_ al final de un texto');
    assert.doesNotMatch(s, FRAGMENTO_UUID, 'prefijo de UUID al final de un texto');
    assert.doesNotMatch(f.nodos.lider.ultima_texto, /local_|[0-9a-f]{8}-/i);
  });
});
