/**
 * Fase 5 de la medicion (tokens por rol): tiempo y RSS de (a) la primera pasada y las lecturas de cada minuto del contador de tokens y (b) el comando
 * `principal.mjs --reconstruir-tokens`, sobre transcripciones FICTICIAS grandes (D9: nada real) que cruzan dos meses. Cada medida va bajo
 * `/usr/bin/time` (`procesos.mjs`), que da el CPU y el RSS maximo del proceso. No cambia los umbrales del veredicto: es una fase aparte, que no entra en
 * `--fases` (la prueba de parametros sigue rechazando fases fuera de 1 a 4) y se corre con `medir-tokens.mjs`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DIA_MS } from '../../recolector/constantes.mjs';
import { paredBogota, generada } from '../../recolector/tiempo.mjs';
import { OPCIONES } from '../../recolector/config.mjs';
import { lanzarMedido } from './procesos.mjs';
import { RUTAS } from './contexto.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const PASADA = path.join(AQUI, 'tokens-pasada.mjs');
const MIB = 1024 * 1024;
const SEGUIMIENTOS = 3;
const LECTURA_BASE = 2 ** 10;
const LECTURA_RANGO = 5 * 2 ** 10;
/** Tamano por omision de las fuentes ficticias: 40 conversaciones de 50 x 50 lineas. */
export const CONVERSACIONES_POR_OMISION = 40;
export const LINEAS_POR_OMISION = 50 * 50;
const DIAS_ATRAS = 40;
const ROLES_FICTICIOS = ['lider', 'fabrica_pi', 'desarrollo_cerebro'];

/** Una linea `assistant` ficticia con su `usage` (ids inventados y unicos). */
function lineaFicticia(conv, i, ms) {
  const id = `msg_${conv}_${i}`;
  return JSON.stringify({
    type: 'assistant', sessionId: conv, uuid: `u-${id}`, requestId: `req_${id}`, timestamp: new Date(ms).toISOString(),
    message: { id, model: 'modelo-ficticio', usage: { input_tokens: i % 7, output_tokens: 50 + (i % 90), cache_creation_input_tokens: i % 300, cache_read_input_tokens: LECTURA_BASE + (i % LECTURA_RANGO) } },
  });
}

/** Escribe `conversaciones` transcripciones ficticias de `lineas` lineas, repartidas en los ultimos `DIAS_ATRAS` dias, mas un `sesiones.log` con roles. */
export function crearTokensFicticios({ raiz, conversaciones, lineas, ahoraMs }) {
  const proyectos = path.join(raiz, 'proyectos');
  const registro = [];
  let bytes = 0;
  for (let c = 0; c < conversaciones; c += 1) {
    const conv = `conv-ficticia-${c}`;
    const carpeta = path.join(proyectos, c % 2 === 0 ? 'proyecto-ficticio-a' : 'proyecto-ficticio-b-cerebro');
    fs.mkdirSync(path.join(carpeta, conv, 'subagents'), { recursive: true });
    const texto = Array.from({ length: lineas }, (_, i) => lineaFicticia(conv, i, ahoraMs - DIAS_ATRAS * DIA_MS + Math.floor((i / lineas) * DIAS_ATRAS * DIA_MS) + c)).join('\n');
    fs.writeFileSync(path.join(carpeta, `${conv}.jsonl`), `${texto}\n`);
    bytes += texto.length;
    if (c % 3 === 0) registro.push(`2026-01-01 00:00:00 ROL ${conv} ${ROLES_FICTICIOS[c % ROLES_FICTICIOS.length]}`);
  }
  fs.writeFileSync(path.join(raiz, 'sesiones.log'), `${registro.join('\n')}\n`);
  return { proyectos, sesionesLog: path.join(raiz, 'sesiones.log'), bytes };
}

const fecha = (ms) => generada(ms).slice(0, 10);

/**
 * @param {{raiz: string, entorno: Record<string, string>, alLimpiar: (fn: Function) => void, pids: number[]}} ctx el contexto de `crearContexto`
 * @param {{conversaciones?: number, lineas?: number, ahoraMs?: number}} [tam] el tamano de las fuentes ficticias
 * @returns {Promise<object>} las cifras de la fase 5
 */
export async function faseTokens(ctx, { conversaciones = CONVERSACIONES_POR_OMISION, lineas = LINEAS_POR_OMISION, ahoraMs = Date.now() } = {}) {
  const dir = path.join(ctx.raiz, 'tokens-ficticios');
  fs.mkdirSync(path.join(dir, 'estado'), { recursive: true });
  const fuentes = crearTokensFicticios({ raiz: dir, conversaciones, lineas, ahoraMs });
  const lanzar = async (nombre, argumentos) => {
    const proceso = lanzarMedido({ comando: process.execPath, argumentos, entorno: ctx.entorno, dir, nombre });
    ctx.alLimpiar(() => proceso.apagar());
    ctx.pids.push(await proceso.pid.catch(() => 0));
    return proceso.termino;
  };
  const salidaPasada = path.join(dir, 'pasada.json');
  const pasada = await lanzar('tokens-pasada', [PASADA, fuentes.proyectos, salidaPasada, String(SEGUIMIENTOS)]);
  const tiempos = fs.existsSync(salidaPasada) ? JSON.parse(fs.readFileSync(salidaPasada, 'utf8')) : null;
  const rutas = Object.fromEntries(OPCIONES.map((o) => [o, path.join(dir, `ficticio${o}`)]));
  Object.assign(rutas, { '--proyectos': fuentes.proyectos, '--sesiones-log': fuentes.sesionesLog, '--estado': path.join(dir, 'estado'), '--entrega': path.join(dir, 'entrega') });
  const desde = fecha(ahoraMs - (paredBogota(ahoraMs).dia + 5) * DIA_MS);
  const reconstruccion = await lanzar('tokens-reconstruir', [
    RUTAS.principal, ...Object.entries(rutas).flat(), '--reconstruir-tokens', desde, '--historia-tokens', path.join(dir, 'dia.jsonl'), '--historia-hora', path.join(dir, 'hora.jsonl'),
  ]);
  return {
    fase: 5, conversaciones, lineas, mib: fuentes.bytes / MIB,
    primeraPasadaS: tiempos?.primeraPasadaS ?? null, seguimientoMedianaS: tiempos?.seguimientoMedianaS ?? null, seguimientoMaxS: tiempos?.seguimientoMaxS ?? null,
    pasadaRssMaxBytes: pasada.medidas?.rssMaxBytes ?? null, pasadaCodigo: pasada.codigo,
    reconstruirS: reconstruccion.medidas?.realS ?? null, reconstruirRssMaxBytes: reconstruccion.medidas?.rssMaxBytes ?? null, reconstruirCodigo: reconstruccion.codigo,
  };
}
