// PRIVACIDAD (orden de Dirección): Cerebro no muestra ni guarda el TEXTO de los mensajes entre sesiones (SendMessage).
// SESION_MSG lleva solo de, para, para_nombre y hora. El cuerpo se usa en memoria para unir envio y recepcion y
// no sale en la foto, en /eventos, en el estado persistido ni en la salida. Todo inventado.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { MINUTO_MS, HORA_MS } from '../../recolector/constantes.mjs';
import { recolectar, dependenciasReales } from '../../recolector/recolectar.mjs';
import { crearGit } from '../../recolector/git.mjs';
import { validarFoto } from '../../sitio/esquema/validar.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { entorno } from './apoyo/repo-git.mjs';
import { montarEscenario, AHORA } from './apoyo/escenario.mjs';
import { asistente, texto, enviar, entranteCon } from './apoyo/transcripcion.mjs';
import { conServidor } from '../servidor/ayuda.mjs';
import { abrirFlujo } from '../servidor/ayuda-eventos.mjs';
const SEGUNDO_MS = MINUTO_MS / 60;

const SUFIJO = crypto.randomBytes(4).toString('hex');
const PRIMERA = `encargo-privado-${SUFIJO} primera linea`;
const SEGUNDA = `segunda-linea-privada-${SUFIJO} del cuerpo`;
const CUERPO = `${PRIMERA}\n${SEGUNDA}`;
const ULTIMO_PROPIO = `ultima frase propia visible ${SUFIJO}`;
const AVISO = 'This came from another Claude session — aviso inventado.';
const ATRIBUTOS = { from: 'uds:/tmp/cc-socks/9.sock', 'from-session': 'local_inventada09', 'from-name': 'Líder de Fábrica' };
const CAMPOS_CERRADOS = ['cantidad', 'de', 'detalle', 'herramienta', 'hora', 'objetivo', 'para', 'para_nombre', 'producto', 'repo', 'texto', 'tipo'];
const git = crearGit({ entorno: entorno(AHORA) });

const tituloBandeja = `titulo-bandeja-${SUFIJO}`;
const bandeja = `# BANDEJA\n\n- [ ] **Para Líder de Fábrica · 13-12** ${tituloBandeja}\n`;

async function montar(d) {
  return montarEscenario(d, {
    historial: [{ texto: bandeja, ms: AHORA - 30 * MINUTO_MS }],
    sesionesLog: ['2026-12-17 09:00:00 ROL s-lider lider', '2026-12-17 09:00:00 ROL s-fab fabrica_cerebro'],
    transcripciones: [
      { id: 'lider', lineas: [asistente('s-lider', AHORA - 6 * MINUTO_MS, [enviar('Fábrica Cerebro', CUERPO)]), asistente('s-lider', AHORA - 5 * MINUTO_MS, [texto(ULTIMO_PROPIO)])] },
      { id: 'fab', lineas: [entranteCon('s-fab', AHORA - 6 * MINUTO_MS + 3 * SEGUNDO_MS, `${CUERPO}\n\n${AVISO}`, ATRIBUTOS)] },
    ],
    commitsCodigo: [{ archivos: { '009-2026-CEREBRO-IDC/a.txt': 'a' }, ms: AHORA - 20 * MINUTO_MS, mensaje: 'cambio inventado' }],
  });
}

function leerTodo(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory()
    ? leerTodo(path.join(dir, e.name)) : [`${path.join(dir, e.name)}\n${fs.readFileSync(path.join(dir, e.name), 'utf8')}`]));
}

async function correr(d) {
  const esc = await montar(d);
  const salida = [];
  const originales = [process.stdout.write, process.stderr.write];
  process.stdout.write = (c) => { salida.push(String(c)); return true; };
  process.stderr.write = (c) => { salida.push(String(c)); return true; };
  let r;
  try {
    r = await recolectar({ config: esc.config, ahoraMs: AHORA, deps: dependenciasReales({ config: esc.config, validarFoto, git }) });
  } finally {
    [process.stdout.write, process.stderr.write] = originales;
  }
  assert.equal(r.ok, true, JSON.stringify(r));
  const textoFoto = fs.readFileSync(path.join(esc.rutas.entrega, 'foto.json'), 'utf8');
  return { esc, salida: salida.join(''), textoFoto, foto: JSON.parse(textoFoto) };
}

const mensajesDe = (foto) => foto.eventos.filter((e) => e.tipo === 'SESION_MSG');

test('foto.json: el SESION_MSG unido es UNA flecha sin texto, sin detalle y solo con los campos de la lista cerrada', async () => {
  await conTemporal(async (d) => {
    const { foto, textoFoto } = await correr(d);
    const m = mensajesDe(foto);
    assert.equal(m.length, 1);
    assert.deepEqual(Object.keys(m[0]).sort(), CAMPOS_CERRADOS);
    assert.deepEqual([m[0].de, m[0].para, m[0].para_nombre, m[0].texto, m[0].detalle], ['lider', 'fabrica_cerebro', 'Fábrica Cerebro', null, null]);
    for (const p of ['encargo-privado', 'segunda-linea']) assert.equal(textoFoto.includes(p), false, p);
  });
});

test('el texto del mensaje no esta en NINGUN archivo ni salida que produce el recolector (foto, estado, entrega, stdout, stderr)', async () => {
  await conTemporal(async (d) => {
    const { esc, salida, textoFoto } = await correr(d);
    const salidas = [...leerTodo(esc.rutas.entrega), ...leerTodo(esc.rutas.estado), salida, textoFoto];
    assert.ok(leerTodo(esc.rutas.estado).length > 0, 'hay estado persistido que revisar');
    for (const contenido of salidas) {
      for (const p of ['encargo-privado', 'segunda-linea', 'del cuerpo', 'primera linea', 'aviso inventado', 'This came from']) assert.equal(contenido.includes(p), false, p);
    }
  });
});

test('lo que cambia a proposito: ultima_texto, la BANDEJA y el texto de los commits ya no salen; los eventos COMMIT y la hora siguen', async () => {
  await conTemporal(async (d) => {
    const { foto } = await correr(d);
    assert.equal(foto.nodos.lider.ultima_texto, null);
    assert.notEqual(foto.nodos.lider.ultima_hora, null);
    assert.ok(foto.bandeja.length > 0 && foto.bandeja.every((b) => b.titulo === null && b.cuerpo === null));
    assert.equal(JSON.stringify(foto).includes(tituloBandeja) || JSON.stringify(foto).includes(ULTIMO_PROPIO), false);
    assert.ok(foto.eventos.some((e) => e.tipo === 'COMMIT'));
  });
});

test('/eventos (SSE): la foto del primer evento tampoco trae texto ni campos fuera de la lista cerrada en SESION_MSG', async () => {
  await conTemporal(async (d) => {
    const { textoFoto } = await correr(d);
    const t = await conServidor({ 'index.html': '<h1>x</h1>', 'foto.json': textoFoto });
    try {
      const f = await abrirFlujo(t.puerto, { cookie: t.cookie });
      await f.esperarEventos(1);
      f.cerrar();
      assert.equal(f.eventos[0].evento, 'foto');
      const m = mensajesDe(JSON.parse(f.eventos[0].data));
      assert.equal(m.length, 1);
      assert.deepEqual(Object.keys(m[0]).sort(), CAMPOS_CERRADOS);
      assert.deepEqual([m[0].texto, m[0].detalle], [null, null]);
      assert.equal(f.cuerpo.includes('encargo-privado'), false);
      assert.equal(f.cuerpo.includes('segunda-linea'), false);
    } finally {
      await t.cerrar();
    }
  });
});

test('el estado persistido de sesiones guarda huellas (hex) y nunca el cuerpo, el resumen ni los avisos', async () => {
  await conTemporal(async (d) => {
    const { esc } = await correr(d);
    const archivo = fs.readdirSync(esc.rutas.estado).find((n) => n.startsWith('sesiones'));
    assert.ok(archivo, 'existe el estado incremental');
    const o = JSON.parse(fs.readFileSync(path.join(esc.rutas.estado, archivo), 'utf8'));
    assert.ok(o.mensajes.length >= 2);
    for (const m of o.mensajes) {
      assert.equal(Object.hasOwn(m, 'texto'), false);
      assert.equal(Object.hasOwn(m, 'resumen'), false);
      assert.match(m.clave, /^[0-9a-f]{16}$/);
    }
  });
});
