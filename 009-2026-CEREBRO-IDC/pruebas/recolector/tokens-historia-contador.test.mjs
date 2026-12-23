// El contador de tokens y la historia por día: cuándo agrega días cerrados y cuándo NO (historia vacía, cifra parcial, corte por memoria). Datos inventados.
import test from 'node:test';
import { SIN_RSS } from './apoyo/sin-rss.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { crearContadorTokens } from '../../recolector/tokens.mjs';
import { leerHistoria } from '../../recolector/historia-tokens.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { instante, linea, montar } from './apoyo/transcripciones-tokens.mjs';

const ROL_LIDER = { roles: new Map([['conv-l', 'lider']]), estado: { sesiones: {}, nombres: {} } };
const respuesta = (dia, hora, id, uso, mes = 12) => linea({ ms: instante(dia, hora, 0, mes), id, req: `r-${id}`, sesion: 'conv-l', uso });
const filaHistoria = (fecha) => `${JSON.stringify({ fecha, roles: {}, origen: 'reconstruido' })}\n`;

/** Un contador con la historia en `<raiz>/historia.jsonl`, la hora de `reloj.ahora` y los avisos recogidos. */
function contadorCon(raiz, reloj, extra = {}) {
  const avisos = [];
  const contador = crearContadorTokens({ rss: SIN_RSS, proyectos: path.join(raiz, 'proyectos'), reloj: () => reloj.ahora, registrar: (l) => avisos.push(l), historia: path.join(raiz, 'historia.jsonl'), ...extra });
  return { contador, avisos };
}
async function leerEn(raiz, reloj, ctx = ROL_LIDER, extra = {}) {
  const { contador, avisos } = contadorCon(raiz, reloj, extra);
  await contador.esperarPrimeraPasada();
  const t = await contador.leer(reloj.ahora, ctx);
  contador.detener();
  return { t, avisos };
}
const montarMes = (raiz, lineas, mtime) => { fs.mkdirSync(path.join(raiz, 'proyectos')); montar(path.join(raiz, 'proyectos'), [{ conv: 'conv-l', lineas }], mtime); };

test('con la historia vacía (sin archivo) no se agrega nada: completo_desde lo fija la reconstrucción', async () => {
  await conTemporal(async (raiz) => {
    const reloj = { ahora: instante(17, 23, 59) };
    montarMes(raiz, [respuesta(12, 9, 'a', [1, 0, 0, 0])], reloj.ahora);
    const { t } = await leerEn(raiz, reloj);
    assert.equal(t.por_rol.completo_desde, null);
    assert.equal(fs.existsSync(path.join(raiz, 'historia.jsonl')), false, 'el archivo ni se crea');
  });
});

test('con la historia al día de ayer, la pasada completa agrega los días CERRADOS con consumo del mes desde completo_desde; un contador recién arrancado los marca «recuperado»', async () => {
  await conTemporal(async (raiz) => {
    const reloj = { ahora: instante(17, 23, 59) };
    fs.writeFileSync(path.join(raiz, 'historia.jsonl'), filaHistoria('2026-12-10'), { mode: 0o600 });
    montarMes(raiz, [respuesta(12, 9, 'a', [1, 2, 3, 4]), respuesta(16, 9, 'b', [5, 0, 0, 0]), respuesta(17, 9, 'c', [9, 0, 0, 0])], reloj.ahora);
    const { t } = await leerEn(raiz, reloj);
    assert.equal(t.por_rol.completo_desde, '2026-12-10');
    const h = (await leerHistoria(path.join(raiz, 'historia.jsonl'))).valor;
    assert.deepEqual([...h.dias.keys()], ['2026-12-10', '2026-12-12', '2026-12-16'], 'hoy no ha cerrado y un día sin consumo no es dato: no lleva línea');
    assert.deepEqual(h.dias.get('2026-12-12'), { lider: [1, 2, 3, 4] });
    assert.deepEqual(h.dias.get('2026-12-16'), { lider: [5, 0, 0, 0] });
    assert.equal(h.dias.has('2026-12-11'), false);
    const lineas = fs.readFileSync(path.join(raiz, 'historia.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
    assert.deepEqual(lineas.slice(1).map((l) => l.origen), ['recuperado', 'recuperado']);
    assert.equal(fs.statSync(path.join(raiz, 'historia.jsonl')).mode & 0o777, 0o600);
    // otra lectura no duplica
    const antes = fs.readFileSync(path.join(raiz, 'historia.jsonl'), 'utf8');
    await leerEn(raiz, reloj);
    assert.equal(fs.readFileSync(path.join(raiz, 'historia.jsonl'), 'utf8'), antes);
  });
});

test('con archivos sin leer (cifra parcial) NO se agrega historia', async () => {
  await conTemporal(async (raiz) => {
    const reloj = { ahora: instante(17, 23, 59) };
    fs.writeFileSync(path.join(raiz, 'historia.jsonl'), filaHistoria('2026-12-10'), { mode: 0o600 });
    montarMes(raiz, [respuesta(12, 9, 'a', [1, 0, 0, 0])], reloj.ahora);
    const ilegible = path.join(raiz, 'proyectos', 'proyecto-inventado-uno', 'conv-l.jsonl');
    fs.chmodSync(ilegible, 0o000);
    try {
      const { t } = await leerEn(raiz, reloj);
      assert.equal(t.sin_leer > 0, true);
    } finally { fs.chmodSync(ilegible, 0o600); }
    assert.equal(fs.readFileSync(path.join(raiz, 'historia.jsonl'), 'utf8'), filaHistoria('2026-12-10'));
  });
});

test('tope de memoria: con el RSS pasado la pasada se corta, sin_leer ≥ 1, queda la línea fija y no se agrega historia', async () => {
  await conTemporal(async (raiz) => {
    const reloj = { ahora: instante(17, 23, 59) };
    fs.writeFileSync(path.join(raiz, 'historia.jsonl'), filaHistoria('2026-12-10'), { mode: 0o600 });
    montarMes(raiz, [respuesta(12, 9, 'a', [1, 0, 0, 0])], reloj.ahora);
    const MB = 1024 * 1024;
    const { t, avisos } = await leerEn(raiz, reloj, ROL_LIDER, { rss: () => 257 * MB });
    assert.equal(t.sin_leer >= 1, true);
    assert.equal(t.mes.total, 0, 'no leyó nada: la cifra es parcial, no inventada');
    assert.equal(avisos.includes('aviso: tokens pasada cortada por memoria'), true);
    assert.equal(fs.readFileSync(path.join(raiz, 'historia.jsonl'), 'utf8'), filaHistoria('2026-12-10'));
    // justo en el tope no corta
    const sano = await leerEn(raiz, reloj, ROL_LIDER, { rss: () => 256 * MB });
    assert.equal(sano.t.sin_leer, 0);
    assert.equal(sano.t.mes.total, 1);
  });
});

test('al cambiar de mes se agrega el último día del mes anterior, que ya cerró', async () => {
  await conTemporal(async (raiz) => {
    const reloj = { ahora: instante(31, 23, 50) };
    fs.writeFileSync(path.join(raiz, 'historia.jsonl'), filaHistoria('2026-12-29'), { mode: 0o600 });
    montarMes(raiz, [respuesta(30, 9, 'a', [1, 0, 0, 0]), respuesta(31, 9, 'b', [7, 0, 0, 0])], instante(31, 23, 55));
    const { contador } = contadorCon(raiz, reloj);
    await contador.esperarPrimeraPasada();
    await contador.leer(reloj.ahora, ROL_LIDER);
    const hist = path.join(raiz, 'historia.jsonl');
    assert.deepEqual([...(await leerHistoria(hist)).valor.dias.keys()], ['2026-12-29', '2026-12-30']);
    reloj.ahora = instante(1, 0, 5, 1, 2027);
    await contador.leer(reloj.ahora, ROL_LIDER);
    await contador.esperarPrimeraPasada();
    const enero = await contador.leer(reloj.ahora, ROL_LIDER);
    contador.detener();
    assert.equal(enero.mes.mes, '2027-01');
    assert.deepEqual((await leerHistoria(hist)).valor.dias.get('2026-12-31'), { lider: [7, 0, 0, 0] });
  });
});
