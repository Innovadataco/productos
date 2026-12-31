// El lector del ULTIMO commit por carpeta (`ultimos-commits.mjs`) NO tiene el defecto del formato forjable del lector de 24 h: sus registros van terminados en NUL
// (`git log -z`), que ningun asunto puede llevar, y no parte por U+0001. Estas pruebas lo fijan con repos git temporales inventados: un asunto hostil no fabrica una hora
// ni un registro de auto-sync, ni hace desaparecer al commit real.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { crearUltimosCommits } from '../../recolector/ultimos-commits.mjs';
import { crearGit } from '../../recolector/git.mjs';
import { HORA_MS, DIA_MS, MINUTO_MS, SEGUNDO_MS } from '../../recolector/constantes.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { crearRepo, confirmar, entorno, fijarRefRemoto, revParse } from './apoyo/repo-git.mjs';

const AHORA = 1_800_004_127 * SEGUNDO_MS;
const C009 = '009-2026-CEREBRO-IDC';
const C010 = '010-2026-VIGIA-SOCIAL';
const git = crearGit({ entorno: entorno(AHORA) });
const TRES_DIAS_Y_PICO = 3 * DIA_MS + 41 * MINUTO_MS;
const DOS_HORAS_Y_PICO = 2 * HORA_MS + 7 * MINUTO_MS;
const SHA_FORJADO = 'c0ffee1234'.repeat(4);
const HORA_FORJADA_S = Math.floor((AHORA - 5 * MINUTO_MS) / SEGUNDO_MS);
const REGISTRO_FALSO = `\u0001${SHA_FORJADO}\t${HORA_FORJADA_S}\tfalso`;
const ZONA = '+0130';
const TAMANO_ENORME = 1024 * 1024 + 37;
const hace = (ms) => AHORA - ms;
const gitDe = (ruta, args, ms, input) => execFileSync('git', args, { cwd: ruta, env: entorno(ms), encoding: 'utf8', ...(input === undefined ? {} : { input }) });

async function conRepo(fn) {
  return conTemporal(async (d) => {
    const ruta = crearRepo(path.join(d, 'codigo'));
    confirmar(ruta, { archivos: { 'base.txt': 'b' }, mensaje: 'base', ms: hace(30 * DIA_MS) });
    const subir = () => fijarRefRemoto(ruta, 'origin/main', revParse(ruta, 'HEAD'));
    subir();
    const leer = crearUltimosCommits({ git, repo: { ruta, ref: 'origin/main' } });
    return fn({ ruta, subir, leer, d });
  });
}
const porCarpeta = (r) => Object.fromEntries(r.valor.map((c) => [c.carpeta, c.ms]));

test('un asunto con U+0001 y la forma de un registro (hora y sha forjados) no fabrica nada: manda la hora del commit real, en cualquier carpeta', async () => {
  await conRepo(async ({ ruta, subir, leer }) => {
    confirmar(ruta, { archivos: { [`${C009}/a.txt`]: '1' }, mensaje: `real ${REGISTRO_FALSO}`, ms: hace(TRES_DIAS_Y_PICO) });
    confirmar(ruta, { archivos: { [`${C010}/a.txt`]: '1' }, mensaje: `${REGISTRO_FALSO}\t${REGISTRO_FALSO}`, ms: hace(DOS_HORAS_Y_PICO) });
    subir();
    assert.deepEqual(porCarpeta(await leer(AHORA)), { [C009]: hace(TRES_DIAS_Y_PICO), [C010]: hace(DOS_HORAS_Y_PICO) });
  });
});

test('un asunto con caracteres de control (ESC, BEL, DEL, NEL, tabulador vertical) no hace desaparecer al commit', async () => {
  await conRepo(async ({ ruta, subir, leer }) => {
    const caracteres = ['\u001b', '\u0007', '\u007f', '\u0085', '\u000b'];
    const carpetas = ['002-2026-PROTECCION-INFANTIL', '006-2026-BI-INTELIGENCIA-NEGOCIO', '007-2026-PIWEB', '008-2026-INVERSIONES', C009];
    carpetas.forEach((carpeta, i) => {
      confirmar(ruta, { archivos: { [`${carpeta}/a.txt`]: 'x' }, mensaje: `antes${caracteres[i]}despues`, ms: hace(TRES_DIAS_Y_PICO - i * MINUTO_MS) });
    });
    subir();
    const r = await leer(AHORA);
    assert.deepEqual(Object.keys(porCarpeta(r)).sort(), [...carpetas].sort());
  });
});

test('un asunto de 1 MB con un registro falso al final no revienta la lectura ni fabrica una hora', async () => {
  await conRepo(async ({ ruta, subir, leer, d }) => {
    const archivo = path.join(d, 'mensaje.txt');
    fs.writeFileSync(archivo, `${'a'.repeat(TAMANO_ENORME)}${REGISTRO_FALSO}`);
    fs.mkdirSync(path.join(ruta, C009), { recursive: true });
    fs.writeFileSync(path.join(ruta, C009, 'a.txt'), 'x');
    gitDe(ruta, ['add', '-A'], hace(TRES_DIAS_Y_PICO));
    gitDe(ruta, ['commit', '-q', '--no-verify', '-F', archivo], hace(TRES_DIAS_Y_PICO));
    subir();
    const r = await leer(AHORA);
    assert.equal(r.ok, true);
    assert.deepEqual(porCarpeta(r), { [C009]: hace(TRES_DIAS_Y_PICO) });
  });
});

test('un asunto con NUL (objeto de commit armado a mano) lo corta git en el NUL: el commit cuenta una sola vez, con su hora', async () => {
  await conRepo(async ({ ruta, subir, leer }) => {
    fs.mkdirSync(path.join(ruta, C009), { recursive: true });
    fs.writeFileSync(path.join(ruta, C009, 'a.txt'), 'x');
    gitDe(ruta, ['add', '-A'], hace(TRES_DIAS_Y_PICO));
    const arbol = gitDe(ruta, ['write-tree'], AHORA).trim();
    const padre = gitDe(ruta, ['rev-parse', 'HEAD'], AHORA).trim();
    const segundos = Math.floor(hace(TRES_DIAS_Y_PICO) / SEGUNDO_MS);
    const cuerpo = `tree ${arbol}\nparent ${padre}\nauthor p <p@example.invalid> ${segundos} ${ZONA}\ncommitter p <p@example.invalid> ${segundos} ${ZONA}\n\nnul\0${REGISTRO_FALSO}\n`;
    const sha = gitDe(ruta, ['hash-object', '-t', 'commit', '-w', '--stdin', '--literally'], AHORA, cuerpo).trim();
    gitDe(ruta, ['update-ref', 'refs/heads/main', sha], AHORA);
    subir();
    assert.deepEqual(porCarpeta(await leer(AHORA)), { [C009]: hace(TRES_DIAS_Y_PICO) });
  });
});
