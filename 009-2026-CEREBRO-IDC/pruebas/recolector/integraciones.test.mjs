import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  INTEGRACIONES, DETALLE_OMISION, leerDetalle, clasificarLlamada, accionDeLlamada,
} from '../../recolector/integraciones.mjs';

const bash = (command) => ({ nombre: 'Bash', entrada: { command } });
/** Llaves inventadas, armadas al correr: ninguna cadena con forma de llave queda escrita en el codigo. */
const FALSA = {
  sk: ['sk', '-', 'FALSO', '1234567890abcdef'].join(''),
  gh: ['gh', 'p_', 'FALSO', 'x'.repeat(30)].join(''),
  bearer: ['Bear', 'er ', 'FALSO', 'abc.def.ghi'].join(''),
};
const clasificar = (llamada, detalle = false) => clasificarLlamada(llamada, { detalle });

test('integraciones: la lista cerrada de nodos de integracion', () => {
  assert.deepEqual([...INTEGRACIONES], ['github', 'google_mcp', 'vps', 'cloudflare', 'telegram']);
  assert.ok(Object.isFrozen(INTEGRACIONES));
});

test('integraciones: gh es github, con herramienta y subcomando y el numero de PR o issue como objetivo', () => {
  assert.deepEqual(clasificar(bash('gh pr create --title "algo" --body "x"')), { para: 'github', herramienta: 'gh pr create', objetivo: null, detalle: null });
  assert.deepEqual(clasificar(bash('gh pr view 42 --json title')), { para: 'github', herramienta: 'gh pr view', objetivo: '42', detalle: null });
  assert.equal(clasificar(bash('gh issue comment #17 -b "hola"')).objetivo, '17');
  assert.equal(clasificar(bash('gh pr merge https://example.invalid/org/repo/pull/99 --squash')).objetivo, '99');
  assert.equal(clasificar(bash('gh run view 123456 --log')).objetivo, '123456');
  assert.deepEqual(clasificar(bash('gh api repos/org-inventada/repo-inventado/pulls?state=open')), {
    para: 'github', herramienta: 'gh api', objetivo: 'repos/org-inventada/repo-inventado/pulls', detalle: null,
  });
});

test('integraciones: comandos compuestos y prefijos: se busca la herramienta en cada tramo', () => {
  assert.equal(clasificar(bash('cd /tmp/x && gh pr list --state open')).herramienta, 'gh pr list');
  assert.equal(clasificar(bash('FOO=1 BAR=2 gh pr view 7')).objetivo, '7');
  assert.equal(clasificar(bash('sudo -n ssh admin@host-inventado uptime')).para, 'vps');
  assert.equal(clasificar(bash('echo hola; ls | wc -l')), null);
});

test('integraciones: ssh es vps y el objetivo es el host, sin usuario ni comando remoto', () => {
  assert.deepEqual(clasificar(bash('ssh -i /ruta/llave -p 2222 admin@vps-inventado.example.invalid "systemctl status x"')), {
    para: 'vps', herramienta: 'ssh', objetivo: 'vps-inventado.example.invalid', detalle: null,
  });
  assert.equal(clasificar(bash('ssh host-corto.example.invalid ls')).objetivo, 'host-corto.example.invalid');
  assert.equal(clasificar(bash('ssh')).objetivo, null);
});

test('integraciones: cloudflared, wrangler y cloudflare son cloudflare, sin objetivo', () => {
  assert.deepEqual(clasificar(bash('wrangler pages deploy ./dist --project-name x')), { para: 'cloudflare', herramienta: 'wrangler pages deploy', objetivo: null, detalle: null });
  assert.equal(clasificar(bash('cloudflared tunnel run mi-tunel')).herramienta, 'cloudflared tunnel run');
  assert.equal(clasificar(bash('npx wrangler whoami')).para, 'cloudflare');
  assert.equal(clasificar({ nombre: 'mcp__cloudflare__listar', entrada: {} }).para, 'cloudflare');
});

test('integraciones: las herramientas MCP de gmail, drive y calendar son google_mcp; el objetivo es el destinatario o el id', () => {
  const g = clasificar({ nombre: 'mcp__conector-gmail__enviar_correo', entrada: { to: 'alguien@example.invalid', subject: 'texto libre', body: 'cuerpo largo' } });
  assert.deepEqual(g, { para: 'google_mcp', herramienta: 'mcp__conector-gmail__enviar_correo', objetivo: 'alguien@example.invalid', detalle: null });
  assert.equal(clasificar({ nombre: 'mcp__drive__read_file_content', entrada: { fileId: 'ID-inventado_123' } }).objetivo, 'ID-inventado_123');
  assert.equal(clasificar({ nombre: 'mcp__calendar__list_events', entrada: { query: 'frase libre' } }).objetivo, null);
  assert.equal(clasificar({ nombre: 'mcp__drive__x', entrada: { fileId: 'con espacios y \n saltos' } }).objetivo, null);
  assert.equal(clasificar({ nombre: 'mcp__otro__buscar', entrada: {} }), null);
});

test('integraciones: telegram, por herramienta o por la llamada a su api, sin que el token de la URL salga', () => {
  assert.equal(clasificar({ nombre: 'mcp__telegram__send_message', entrada: { chat_id: '12345' } }).para, 'telegram');
  const r = clasificar(bash(`curl -s https://api.telegram.org/bot${FALSA.sk}/sendMessage -d chat_id=1`));
  assert.deepEqual(r, { para: 'telegram', herramienta: 'curl', objetivo: null, detalle: null });
  assert.equal(clasificar(bash('telegram-send --texto hola')).para, 'telegram');
});

test('integraciones: lo demas no es integracion', () => {
  for (const l of [bash('git status'), bash('npm test'), { nombre: 'Read', entrada: { file_path: '/x/y' } }, { nombre: 'SendMessage', entrada: { to: 'a', message: 'b' } }, bash(''), { nombre: 'Bash', entrada: {} }, { nombre: 5, entrada: null }, null, undefined]) {
    assert.equal(clasificar(l), null);
  }
});

test('integraciones: un argumento con forma de llave NO sale en herramienta ni en objetivo (con y sin detalle)', () => {
  const comandos = [
    `gh pr view 5 --token=${FALSA.sk}`,
    `gh api repos/o/r/issues -H "Authorization: ${FALSA.bearer}"`,
    `GH_TOKEN=${FALSA.gh} gh pr list`,
    `ssh -o "SetEnv TOKEN=${FALSA.gh}" usuario@host-inventado ls`,
    `wrangler pages deploy --api-token ${FALSA.sk}`,
    `gh ${FALSA.gh} pr create`,
  ];
  for (const c of comandos) {
    const r = clasificar(bash(c));
    assert.notEqual(r, null, c);
    for (const campo of [r.herramienta, r.objetivo ?? '']) {
      for (const f of Object.values(FALSA)) assert.equal(campo.includes(f), false, `${c} -> ${campo}`);
      assert.equal(/FALSO/.test(campo), false, `${c} -> ${campo}`);
    }
    assert.equal(r.detalle, null);
  }
});

test('integraciones: interruptor del detalle: "no" (omision) deja detalle en null; "si" lleva el comando completo con tope de 4000', () => {
  assert.equal(DETALLE_OMISION, 'no');
  const comando = `gh pr view 5 --json title ${'x'.repeat(5000)}`;
  assert.equal(clasificar(bash(comando), false).detalle, null);
  const con = clasificar(bash(comando), true).detalle;
  assert.equal(con.length, 4000);
  assert.ok(con.startsWith('gh pr view 5 --json title'));
  assert.equal(clasificar({ nombre: 'mcp__drive__read', entrada: { fileId: 'abc' } }, true).detalle, JSON.stringify({ fileId: 'abc' }));
  assert.equal(clasificar({ nombre: 'mcp__drive__read', entrada: { fileId: 'abc' } }, false).detalle, null);
});

test('integraciones: leerDetalle acepta solo si y no; todo lo demas es invalido', () => {
  assert.equal(leerDetalle('si'), true);
  assert.equal(leerDetalle('no'), false);
  for (const malo of ['SI', 'true', '1', '', undefined, null, 'si ']) assert.equal(leerDetalle(malo), null, String(malo));
});

test('integraciones: topes de herramienta (80) y objetivo (300)', () => {
  const r = clasificar({ nombre: `mcp__gmail__${'x'.repeat(200)}`, entrada: { to: `${'a'.repeat(400)}@example.invalid` } });
  assert.equal(r.herramienta.length, 80);
  assert.equal(r.objetivo, null, 'un destinatario fuera de tope no se publica recortado: se descarta');
});

test('integraciones: accionDeLlamada da herramienta y objetivo, y nunca el resto de los argumentos', () => {
  assert.equal(accionDeLlamada(bash('gh pr view 42 --token=FALSO')), 'gh pr view · 42');
  assert.equal(accionDeLlamada(bash('git commit -m "texto largo con detalle"')), 'git commit');
  assert.equal(accionDeLlamada({ nombre: 'Edit', entrada: { file_path: '/x/y/archivo.mjs', old_string: 'secreto' } }), 'Edit · /x/y/archivo.mjs');
  assert.equal(accionDeLlamada({ nombre: 'WebSearch', entrada: { query: 'frase' } }), 'WebSearch');
  assert.equal(accionDeLlamada({ nombre: 'SendMessage', entrada: { to: 'Fábrica PI', message: 'x' } }), 'SendMessage · Fábrica PI');
  assert.equal(accionDeLlamada(null), null);
});

test('integraciones: la tabla de clasificacion vive en un solo modulo', () => {
  const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../recolector');
  const duenos = fs.readdirSync(dir).filter((f) => f.endsWith('.mjs') && /['"`]wrangler|cloudflared/.test(fs.readFileSync(path.join(dir, f), 'utf8')));
  assert.deepEqual(duenos, ['integraciones.mjs']);
});
