/**
 * Las cuatro fases de la medicion, sobre las fuentes ficticias de `contexto.mjs` (D9: nada real). Cada fase devuelve un
 * objeto con sus cifras; `medir.mjs` las imprime, las guarda y las juzga.
 *  1. recolectar.sh cada `intervaloS` x N corridas, cada una bajo `/usr/bin/time` (`-l` en macOS, `-v` en Linux; suma a sus hijos).
 *  2. el residente `duracion` en reposo y con cambios, bajo `time`, con `ps -o rss=` cada `muestreoS`; y un cliente SSE
 *     contra el servidor real cuenta los bytes que recibe.
 *  3. el arnes de contadores: corridas por minuto y fuentes releidas por corrida.
 *  4. punta a punta: R marcas (una frase inventada tras un SendMessage en una transcripcion) hasta que un cliente SSE recibe el delta.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROLES, SEGUNDO_MS, MINUTO_MS, HORA_MS } from '../../recolector/constantes.mjs';
import { aplicarCambio } from './fuentes-ficticias.mjs';
import { conectarSse } from './cliente-sse.mjs';
import { cpuSPorHora, mediana, maximo, pendienteRss } from './calculos.mjs';
import { lanzarMedido, rssKb } from './procesos.mjs';
import { RUTAS, dormir, esperarFoto, escenarioCaliente, lanzarCambios, lanzarPropio, lanzarServidor } from './contexto.mjs';

const SEGUNDOS_POR_HORA = HORA_MS / SEGUNDO_MS;
const TOPE_MARCA_MS = 20 * SEGUNDO_MS;
const MARGEN_ARNES_MS = 60 * SEGUNDO_MS;
const BASH = '/bin/bash';

const nombreDe = (base, conCambios) => `${base}-${conCambios ? 'cambios' : 'reposo'}`;
const dormirHasta = (ms) => dormir(Math.max(0, ms - Date.now()));
const suma = (lista) => lista.reduce((s, n) => s + n, 0);

/** Una corrida de `recolectar.sh` bajo `time`. @returns {Promise<{codigo: number|null, medidas: object|null}>} */
async function correrRecolectarSh(ctx, esc, nombre) {
  const proceso = lanzarMedido({
    comando: BASH, argumentos: [RUTAS.recolectarSh, ...esc.argv], entorno: { ...ctx.entorno, CEREBRO_NODE: process.execPath }, dir: ctx.raiz, nombre,
  });
  ctx.alLimpiar(() => proceso.apagar());
  ctx.pids.push(await proceso.pid.catch(() => 0));
  return proceso.termino;
}

/** Fase 1. */
export async function faseRecolectar(ctx, { conCambios }) {
  const { corridas, intervaloS } = ctx.parametros;
  const nombre = nombreDe('recolectar', conCambios);
  const esc = escenarioCaliente(ctx, nombre);
  const cambios = conCambios ? lanzarCambios(ctx) : null;
  const salidas = [];
  const inicio = Date.now();
  try {
    for (let i = 0; i < corridas; i += 1) {
      await dormirHasta(inicio + i * intervaloS * SEGUNDO_MS);
      salidas.push(await correrRecolectarSh(ctx, esc, `${nombre}-${i}`));
    }
  } finally {
    await cambios?.detener();
  }
  const paredS = Math.max(corridas * intervaloS, (Date.now() - inicio) / SEGUNDO_MS);
  const medidas = salidas.map((s) => s.medidas).filter((m) => m !== null);
  const sinMedida = salidas.length - medidas.length;
  const cpuS = suma(medidas.map((m) => m.cpuS));
  const codigos = {};
  for (const s of salidas) codigos[String(s.codigo)] = (codigos[String(s.codigo)] ?? 0) + 1;
  return {
    fase: 1, escenario: nombre, corridas, intervaloS, paredS, cpuS, sinMedida, codigos,
    cpuSPorHora: sinMedida > 0 ? null : cpuSPorHora({ cpuS, paredS }),
    rssMaxBytes: maximo(medidas.map((m) => m.rssMaxBytes)),
    realMedianaS: mediana(medidas.map((m) => m.realS)), realMaximoS: maximo(medidas.map((m) => m.realS)),
    fallidas: salidas.filter((s) => s.codigo !== 0).length,
  };
}

/** Residente bajo `time` + su primera foto + servidor + cliente SSE, listo para medir. */
async function arrancarResidenteMedido(ctx, esc, nombre) {
  const proceso = lanzarMedido({ comando: process.execPath, argumentos: [RUTAS.residente, ...esc.argv], entorno: ctx.entorno, dir: ctx.raiz, nombre });
  ctx.alLimpiar(() => proceso.apagar());
  const pid = await proceso.pid;
  ctx.pids.push(pid);
  if (!(await esperarFoto(esc.entrega))) throw new Error('el residente no entrego su primera foto');
  const servidor = await lanzarServidor(ctx, esc.entrega);
  const cliente = await conectarSse({ puerto: servidor.puerto });
  ctx.alLimpiar(() => cliente.cerrar());
  return { proceso, pid, servidor, cliente };
}

/** Toma el RSS cada `muestreoS` hasta `duracionS` (o hasta que el proceso salga solo). @returns {Promise<Array<{minuto: number, rssKb: number}>>} */
async function muestrearRss({ pid, termino, duracionS, muestreoS }) {
  const muestras = [];
  const estado = { salio: false };
  termino.then(() => { estado.salio = true; });
  const inicio = Date.now();
  const tomar = async () => {
    const kb = await rssKb(pid);
    if (kb !== null) muestras.push({ minuto: (Date.now() - inicio) / MINUTO_MS, rssKb: kb });
  };
  await tomar();
  for (let t = muestreoS; t < duracionS && !estado.salio; t += muestreoS) {
    await dormirHasta(inicio + t * SEGUNDO_MS);
    await tomar();
  }
  if (!estado.salio) { await dormirHasta(inicio + duracionS * SEGUNDO_MS); await tomar(); }
  return muestras;
}

/** Fase 2. */
export async function faseResidente(ctx, { conCambios }) {
  const { residenteS, muestreoS } = ctx.parametros;
  const nombre = nombreDe('residente', conCambios);
  const esc = escenarioCaliente(ctx, nombre);
  const { proceso, pid, servidor, cliente } = await arrancarResidenteMedido(ctx, esc, nombre);
  const cambios = conCambios ? lanzarCambios(ctx) : null;
  const inicioCliente = Date.now();
  let muestras;
  try {
    muestras = await muestrearRss({ pid, termino: proceso.termino, duracionS: residenteS, muestreoS });
  } finally {
    await cambios?.detener();
  }
  const bytes = cliente.bytes();
  const ventanaS = (Date.now() - inicioCliente) / SEGUNDO_MS;
  cliente.cerrar();
  await servidor.detener();
  await proceso.apagar();
  const fin = await proceso.termino;
  const pendiente = pendienteRss(muestras);
  const paredS = fin.medidas?.realS ?? ventanaS;
  return {
    fase: 2, escenario: nombre, duracionS: paredS, codigo: fin.codigo, avisos: fin.avisos, muestras,
    cpuS: fin.medidas?.cpuS ?? null, cpuSPorHora: fin.medidas === null ? null : cpuSPorHora({ cpuS: fin.medidas.cpuS, paredS }),
    rssMaxBytes: fin.medidas?.rssMaxBytes ?? null, pendienteMbH: pendiente.ok ? pendiente.valor.mbPorHora : null,
    bytesRecibidos: bytes, bytesPorHora: (bytes / ventanaS) * SEGUNDOS_POR_HORA, eventosSse: cliente.eventos().length,
  };
}

/** Fase 3. */
export async function faseArnes(ctx, { conCambios }) {
  const { arnesS } = ctx.parametros;
  const nombre = nombreDe('arnes', conCambios);
  const esc = escenarioCaliente(ctx, nombre);
  const salida = path.join(ctx.raiz, `${nombre}.json`);
  const cambios = conCambios ? lanzarCambios(ctx) : null;
  try {
    const arnes = lanzarPropio(ctx, process.execPath, [RUTAS.arnes, '--duracion-s', String(arnesS), '--salida', salida, ...esc.argv]);
    const tope = new Promise((resolver) => { setTimeout(() => resolver({ codigo: 'TOPE' }), arnesS * SEGUNDO_MS + MARGEN_ARNES_MS).unref(); });
    const { codigo } = await Promise.race([arnes.cerrado, tope]);
    if (codigo !== 0) throw new Error(`el arnes salio con ${codigo}`);
  } finally {
    await cambios?.detener();
  }
  return { fase: 3, escenario: nombre, ...JSON.parse(fs.readFileSync(salida, 'utf8')) };
}

/** La marca es un numero de PR largo e inventado (`gh pr view <numero>`): llega a la foto como el objetivo de un evento INTEGRACION. */
const BASE_MARCA = 9 * 10 ** 8;

/** Una marca: una llamada inventada en una transcripcion con rol; devuelve los ms hasta que el cliente SSE la recibe, o `null`. */
async function medirUnaMarca({ ctx, cliente, i }) {
  const marca = String(BASE_MARCA + i + 1);
  const roles = Math.min(ROLES.length, ctx.fuentes.transcripciones.length);
  const espera = cliente.esperarMarca(marca, TOPE_MARCA_MS);
  const t0 = Date.now();
  aplicarCambio({ fuentes: ctx.fuentes, tipo: 'mensaje', indice: i % roles, texto: marca, ahoraMs: t0 });
  const llegada = await espera;
  return llegada === null ? null : llegada - t0;
}

/** Fase 4: con los cambios en marcha (el caso mas cargado), R marcas una tras otra. */
export async function fasePuntaAPunta(ctx) {
  const { repeticiones, pausaRepS } = ctx.parametros;
  const nombre = 'punta-a-punta';
  const esc = escenarioCaliente(ctx, nombre);
  const residente = lanzarPropio(ctx, process.execPath, [RUTAS.residente, ...esc.argv]);
  if (!(await esperarFoto(esc.entrega))) throw new Error('el residente no entrego su primera foto');
  const servidor = await lanzarServidor(ctx, esc.entrega);
  const cliente = await conectarSse({ puerto: servidor.puerto });
  const cambios = lanzarCambios(ctx);
  const latenciasMs = [];
  let perdidas = 0;
  try {
    for (let i = 0; i < repeticiones; i += 1) {
      const ms = await medirUnaMarca({ ctx, cliente, i });
      if (ms === null) perdidas += 1;
      else latenciasMs.push(ms);
      await dormir(pausaRepS * SEGUNDO_MS);
    }
  } finally {
    cliente.cerrar();
    await cambios.detener();
    await servidor.detener();
    await residente.detener();
  }
  return {
    fase: 4, escenario: nombre, repeticiones, recibidas: latenciasMs.length, perdidas, latenciasMs,
    medianaMs: mediana(latenciasMs), maximoMs: maximo(latenciasMs), criterioMs: perdidas > 0 ? TOPE_MARCA_MS : maximo(latenciasMs),
  };
}
