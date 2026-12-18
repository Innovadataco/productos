// Corrida completa inventada con --dominio-propio y un conector MCP con UUID (fase 3): ni el dominio ni el UUID
// llegan a la foto, a los archivos de estado ni al log. Todo inventado.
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
import { asistente, herramienta } from './apoyo/transcripcion.mjs';

const git = crearGit({ entorno: entorno(AHORA) });
const DOMINIO = 'org-inventada.example';
const UUID = '12345678-1234-4123-8123-123456789abc';
const llamadas = [
  herramienta('Bash', { command: `curl -s -H "X-Inventado: ZZ" https://panel.${DOMINIO}/x` }),
  herramienta(`mcp__${UUID}__search_files`, { query: 'inventado' }),
  herramienta(`mcp__${UUID}__batch`, { query: 'inventado' }),
];

const escenario = (d) => montarEscenario(d, {
  sesionesLog: ['2027-01-15 09:00:00 ROL s-dev desarrollo_cerebro'],
  transcripciones: [{ id: 's-dev', edadMin: 1, lineas: llamadas.map((l, i) => asistente('s-dev', AHORA - (3 - i) * MINUTO_MS, [l])) }],
});

async function correr(esc, config) {
  const log = [];
  const original = process.stderr.write;
  process.stderr.write = (c, ...resto) => { log.push(String(c)); return typeof resto.at(-1) === 'function' ? resto.at(-1)() : true; };
  try {
    const deps = dependenciasReales({ config, validarFoto: simulado, git });
    const r = await recolectar({ config, ahoraMs: esc.ahoraMs, deps });
    return { r, log: log.join('') };
  } finally {
    process.stderr.write = original;
  }
}
const archivosDe = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? archivosDe(path.join(dir, e.name)) : [path.join(dir, e.name)]));
const todoLoEscrito = (esc) => [esc.rutas.entrega, esc.rutas.estado].flatMap((dir) => archivosDe(dir).map((f) => fs.readFileSync(f, 'utf8')));

for (const detalle of [false, true]) {
  test(`dominio-corrida (detalle ${detalle ? 'si' : 'no'}): cloudflare por curl y google_mcp por UUID salen en la foto, sin el dominio ni el UUID en ninguna parte`, async () => {
    await conTemporal(async (d) => {
      const esc = await escenario(d);
      const config = { ...esc.config, dominioPropio: DOMINIO, integracionDetalle: detalle };
      const primera = await correr(esc, config);
      assert.equal(primera.r.ok, true);
      const segunda = await correr({ ...esc, ahoraMs: AHORA + MINUTO_MS }, config);
      assert.equal(segunda.r.ok, true);
      const foto = JSON.parse(fs.readFileSync(path.join(esc.rutas.entrega, 'foto.json'), 'utf8'));
      const integraciones = foto.eventos.filter((e) => e.tipo === 'INTEGRACION').map((e) => [e.para, e.herramienta]);
      assert.ok(integraciones.some(([p, h]) => p === 'cloudflare' && h === 'curl'), JSON.stringify(integraciones));
      assert.ok(integraciones.some(([p, h]) => p === 'google_mcp' && h === 'search_files'), JSON.stringify(integraciones));
      assert.equal(integraciones.some(([, h]) => h.includes('batch')), false, 'un conector con UUID fuera de la lista no es integracion');
      const escrito = [...todoLoEscrito(esc), primera.log, segunda.log];
      for (const prohibido of [DOMINIO, 'org-inventada', UUID, '12345678-1234']) {
        escrito.forEach((t, i) => assert.equal(t.includes(prohibido), false, `${prohibido} en la salida ${i}`));
      }
    });
  });
}

test('dominio-corrida: sin --dominio-propio el curl no es integracion', async () => {
  await conTemporal(async (d) => {
    const esc = await escenario(d);
    const { r } = await correr(esc, { ...esc.config, integracionDetalle: false });
    assert.equal(r.ok, true);
    const foto = JSON.parse(fs.readFileSync(path.join(esc.rutas.entrega, 'foto.json'), 'utf8'));
    assert.equal(foto.eventos.some((e) => e.tipo === 'INTEGRACION' && e.para === 'cloudflare'), false);
  });
});
