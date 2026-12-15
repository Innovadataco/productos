/**
 * Medicion del recolector residente contra `recolectar.sh` (condicion de la GATE 2; D9: SOLO fuentes ficticias).
 * Es un programa de node y no un `.sh`: lleva temporizadores, regresion, un cliente SSE, varios procesos con su PID y una
 * limpieza que debe correr tambien al interrumpirse; en bash eso seria mas largo y mas fragil. Fases (ver `fases.mjs`):
 *   1 recolectar.sh x N corridas, 2 residente M minutos, 3 arnes de contadores, 4 punta a punta con R marcas;
 * las fases 1 a 3 en reposo y con cambios. Imprime una linea por fase y el veredicto, y escribe un JSON por fase y un
 * `resumen.json` en la carpeta `--salida` (fuera del repo). Todo lo temporal vive en una carpeta propia que se borra al
 * terminar o al interrumpirse (SIGINT, SIGTERM, SIGHUP: sale con 130).
 *
 *   node scripts/medicion/medir.mjs --salida <carpeta absoluta> [--corridas 15] [--intervalo-s 60] [--residente-min 15]
 *     [--muestreo-s 60] [--arnes-min 3] [--repeticiones 20] [--pausa-rep-s 3] [--transcripciones 100]
 *     [--mib-por-transcripcion 15] [--commits 300] [--commits-bandeja 100] [--commits-repos 30]
 *     [--cambio-transcripcion-s 2] [--cambio-bandeja-s 300] [--cambio-commit-s 600] [--fases 1,2,3,4] [--tmp <carpeta>]
 * Salida del programa: 0 si termino (el veredicto va impreso, no en el codigo), 1 si fallo, 2 por parametros, 130 si lo interrumpieron.
 */
import fs from 'node:fs';
import path from 'node:path';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { leerParametros } from './parametros.mjs';
import { veredicto } from './calculos.mjs';
import { lineaDeFase, lineasDeVeredicto, medidasParaVeredicto } from './informe.mjs';
import { crearContexto, prepararFuentes } from './contexto.mjs';
import { faseRecolectar, faseResidente, faseArnes, fasePuntaAPunta } from './fases.mjs';

const MODO_ARCHIVO = 0o600;
const SALIDA_INTERRUMPIDA = 130;
const ESCENARIOS = Object.freeze([false, true]);

const escribirJson = (salida, nombre, objeto) => fs.writeFileSync(path.join(salida, nombre), `${JSON.stringify(objeto, null, 2)}\n`, { mode: MODO_ARCHIVO });
const escenarioDe = (conCambios) => (conCambios ? 'cambios' : 'reposo');

/** Corre una fase, imprime su linea y guarda su JSON. @returns {Promise<object>} su resultado */
async function correrFase({ ctx, salida, archivo, correr }) {
  const resultado = await correr();
  ctx.escribir(lineaDeFase(resultado));
  escribirJson(salida, archivo, resultado);
  return resultado;
}

/** Los parametros que van al resumen: sin las rutas (`salida`, `tmp`). */
const parametrosDelResumen = ({ salida: _s, tmp: _t, ...resto }) => resto;

/**
 * Corre las fases pedidas sobre un contexto ya creado (el que llama lo limpia).
 * @returns {Promise<{resultados: object, veredicto: object, pids: number[], raiz: string}>}
 */
export async function medir(ctx) {
  const { fases, salida } = ctx.parametros;
  fs.mkdirSync(salida, { recursive: true, mode: 0o700 });
  const { corridas } = await prepararFuentes(ctx);
  ctx.escribir(`fuentes ficticias listas · calentamiento de ${corridas} corrida(s) de principal.mjs`);
  const resultados = { recolectar: {}, residente: {}, arnes: {}, puntaAPunta: null };
  const porFase = [[1, 'recolectar', 'recolectar', faseRecolectar], [2, 'residente', 'residente', faseResidente], [3, 'arnes', 'arnes', faseArnes]];
  for (const [numero, clave, nombre, fase] of porFase) {
    if (!fases.includes(numero)) continue;
    for (const conCambios of ESCENARIOS) {
      const archivo = `fase${numero}-${nombre}-${escenarioDe(conCambios)}.json`;
      resultados[clave][escenarioDe(conCambios)] = await correrFase({ ctx, salida, archivo, correr: () => fase(ctx, { conCambios }) });
    }
  }
  if (fases.includes(4)) resultados.puntaAPunta = await correrFase({ ctx, salida, archivo: 'fase4-punta-a-punta.json', correr: () => fasePuntaAPunta(ctx) });
  const juicio = veredicto(medidasParaVeredicto(resultados));
  for (const linea of lineasDeVeredicto(juicio)) ctx.escribir(linea);
  escribirJson(salida, 'resumen.json', { parametros: parametrosDelResumen(ctx.parametros), resultados, veredicto: juicio });
  return { resultados, veredicto: juicio, pids: [...ctx.pids], raiz: ctx.raiz };
}

/**
 * Crea el contexto, mide y limpia siempre (procesos y carpeta temporal).
 * @param {object} parametros los de `leerParametros`
 * @param {{escribir?: (linea: string) => void}} [opciones]
 */
export async function ejecutarMedicion(parametros, opciones = {}) {
  const ctx = crearContexto(parametros, opciones);
  try {
    return await medir(ctx);
  } finally {
    await ctx.limpiar();
  }
}

const USO = 'uso: node scripts/medicion/medir.mjs --salida <carpeta absoluta> [opciones: ver el encabezado del archivo]';

async function principal(argv) {
  const lectura = leerParametros(argv);
  if (!lectura.ok) {
    process.stderr.write(`${lectura.error}\n${USO}\n`);
    process.exit(2);
  }
  const ctx = crearContexto(lectura.valor);
  const estado = { interrumpido: false };
  const alSenal = (senal) => {
    if (estado.interrumpido) return;
    estado.interrumpido = true;
    process.stderr.write(`interrumpido (${senal}): se apagan los procesos propios y se limpia\n`);
    ctx.limpiar().finally(() => process.exit(SALIDA_INTERRUMPIDA));
  };
  for (const senal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(senal, () => alSenal(senal));
  try {
    await medir(ctx);
    ctx.escribir('resultados guardados en la carpeta de --salida');
  } catch {
    if (!estado.interrumpido) process.stderr.write('la medicion fallo\n');
    await ctx.limpiar();
    process.exit(estado.interrumpido ? SALIDA_INTERRUMPIDA : 1);
  }
  await ctx.limpiar();
  process.exit(0);
}

function esElPrograma() {
  try {
    return process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (esElPrograma()) principal(process.argv.slice(2));
