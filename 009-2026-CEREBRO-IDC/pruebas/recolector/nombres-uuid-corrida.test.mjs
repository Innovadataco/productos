// Corrida completa con conectores MCP de UUID inventado: el UUID no llega a la foto, a los estados ni al log.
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
const UUID = '12345678-1234-4123-8123-123456789abc';
// Con bordes: los hashes de commit de 40 hexadecimales de la foto no son un UUID sin guiones.
const RE_UUID = /(?<![0-9a-f])[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}(?![0-9a-f])/i;
const llamadas = [
  herramienta(`mcp__${UUID}__search_files`, { query: 'inventado' }),
  herramienta(`mcp__${UUID}__otra`, { file_path: '/x/y' }),
  herramienta(`mcp__${UUID}__sin_argumentos`, {}),
  herramienta(`mcp__${UUID.toUpperCase()}__otra_mayuscula`, { file_path: '/x/z' }),
  herramienta(`mcp__${UUID.replaceAll('-', '')}__sin_guiones`, { file_path: '/x/w' }),
  herramienta('SendMessage', { to: `mcp__${UUID}__x`, message: 'hola', summary: 'resumen' }),
  herramienta('SendMessage', { to: UUID.replaceAll('-', ''), message: 'hola', summary: 'resumen' }),
];

test('uuid-corrida: ningun UUID en foto.json, sesiones.json, estado.json ni stderr', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d, {
      sesionesLog: ['2027-01-15 09:00:00 ROL s-dev desarrollo_cerebro'],
      transcripciones: [{ id: 's-dev', edadMin: 1, lineas: llamadas.map((l, i) => asistente('s-dev', AHORA - (4 - i) * MINUTO_MS, [l])) }],
    });
    const log = [];
    const original = process.stderr.write;
    process.stderr.write = (c, ...resto) => { log.push(String(c)); return typeof resto.at(-1) === 'function' ? resto.at(-1)() : true; };
    try {
      for (const ahoraMs of [esc.ahoraMs, esc.ahoraMs + MINUTO_MS]) {
        const deps = dependenciasReales({ config: esc.config, validarFoto: simulado, git });
        assert.equal((await recolectar({ config: esc.config, ahoraMs, deps })).ok, true);
      }
    } finally {
      process.stderr.write = original;
    }
    const archivos = [path.join(esc.rutas.entrega, 'foto.json'), ...['sesiones.json', 'estado.json'].map((n) => path.join(esc.rutas.estado, n))]
      .filter((r) => fs.existsSync(r));
    assert.ok(archivos.length >= 2, archivos.join());
    const textos = [...archivos.map((r) => fs.readFileSync(r, 'utf8')), log.join('')];
    textos.forEach((t, i) => assert.doesNotMatch(t, RE_UUID, `UUID en la salida ${i}`));
    assert.match(fs.readFileSync(archivos[0], 'utf8'), /search_files/);
  });
});
