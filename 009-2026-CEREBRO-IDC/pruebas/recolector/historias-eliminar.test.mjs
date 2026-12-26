// La regla del prefijo «ELIMINAR · <rol>» (solo tokens) llega tambien a las historias: la reconstruccion (`reconstruir-tokens.mjs`) y la recuperacion de
// huecos del residente comparten `crearRolDe`, asi que una conversacion titulada «ELIMINAR · CEO IDC (hasta 23-12)» cae en ceo_idc en la historia por
// dia y por hora, no en `otras`. Fuentes inventadas. Mutante que las pone en rojo: `crearRolDe` sin `rolDeTituloTokens` (todo cae en `otras`).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { reconstruirTokens } from '../../recolector/reconstruir-tokens.mjs';
import { crearContadorTokens } from '../../recolector/tokens.mjs';
import { leerHistoria } from '../../recolector/historia-tokens.mjs';
import { leerHoras } from '../../recolector/historia-hora.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { instante, linea, lineaTitulo, montar } from './apoyo/transcripciones-tokens.mjs';
import { SIN_RSS } from './apoyo/sin-rss.mjs';

const TITULO = 'ELIMINAR · CEO IDC (hasta 23-12)';
const SIN_CONTEXTO = { roles: new Map(), estado: { sesiones: {}, nombres: {} } };
const resp = (dia, hora, id, n) => linea({ ms: instante(dia, hora, 5), id, req: `r-${id}`, sesion: 'conv-elim', uso: [n, 0, 0, 0] });

/** Una conversacion titulada «ELIMINAR · CEO IDC» con consumo el 9 y el 10 de diciembre (sin linea ROL ni carpeta con pista). */
function preparar(raiz, ahoraMs) {
  const proyectos = path.join(raiz, 'proyectos');
  fs.mkdirSync(proyectos);
  montar(proyectos, [{ conv: 'conv-elim', lineas: [lineaTitulo('conv-elim', TITULO), resp(9, 9, 'a', 4), resp(10, 22, 'b', 6)] }], ahoraMs);
  const log = path.join(raiz, 'sesiones.log');
  fs.writeFileSync(log, '2026-12-01 09:00:00 ROL otra-conv lider\n');
  return { proyectos, sesionesLog: log, historiaTokens: path.join(raiz, 'dia.jsonl'), historiaHora: path.join(raiz, 'hora.jsonl') };
}

test('reconstruccion: los tokens de una conversacion titulada «ELIMINAR · CEO IDC (hasta 23-12)» caen en ceo_idc en la historia por dia y por hora', async () => {
  await conTemporal(async (raiz) => {
    const ahora = instante(12, 10, 0);
    const cfg = { ...preparar(raiz, ahora), reconstruirTokens: '2026-12-08' };
    const r = await reconstruirTokens({ rss: SIN_RSS, config: cfg, ahoraMs: ahora });
    assert.equal(r.ok, true, JSON.stringify(r));
    const dias = (await leerHistoria(cfg.historiaTokens)).valor.dias;
    assert.deepEqual(dias.get('2026-12-09'), { ceo_idc: [4, 0, 0, 0] });
    assert.deepEqual(dias.get('2026-12-10'), { ceo_idc: [6, 0, 0, 0] });
    const horas = (await leerHoras(cfg.historiaHora)).valor;
    assert.deepEqual(horas.get('2026-12-09T09'), { ceo_idc: 4 });
    assert.deepEqual(horas.get('2026-12-10T22'), { ceo_idc: 6 });
    for (const fila of [...dias.values(), ...horas.values()]) assert.equal('otras' in fila, false, 'nada cae en otras');
  });
});

test('recuperacion de huecos del residente: el dia y la hora recuperados de esa conversacion tambien son de ceo_idc', async () => {
  await conTemporal(async (raiz) => {
    const ahora = instante(12, 0, 30);
    const cfg = preparar(raiz, ahora);
    const previo = `${JSON.stringify({ fecha: '2026-12-08', roles: { lider: [1, 0, 0, 0] }, origen: 'reconstruido' })}\n`;
    fs.writeFileSync(cfg.historiaTokens, previo, { mode: 0o600 });
    fs.writeFileSync(cfg.historiaHora, `${JSON.stringify({ hora: '2026-12-08T10', roles: { lider: 1 } })}\n`, { mode: 0o600 });
    const contador = crearContadorTokens({ rss: SIN_RSS, proyectos: cfg.proyectos, reloj: () => ahora, historia: cfg.historiaTokens, historiaHora: cfg.historiaHora });
    await contador.esperarPrimeraPasada();
    await contador.leer(ahora, SIN_CONTEXTO);
    contador.detener();
    const dias = (await leerHistoria(cfg.historiaTokens)).valor.dias;
    assert.deepEqual(dias.get('2026-12-09'), { ceo_idc: [4, 0, 0, 0] });
    assert.deepEqual(dias.get('2026-12-10'), { ceo_idc: [6, 0, 0, 0] });
    const horas = (await leerHoras(cfg.historiaHora)).valor;
    assert.deepEqual(horas.get('2026-12-10T22'), { ceo_idc: 6 });
    for (const fila of [...dias.values(), ...horas.values()]) assert.equal('otras' in fila, false, 'nada cae en otras');
  });
});
