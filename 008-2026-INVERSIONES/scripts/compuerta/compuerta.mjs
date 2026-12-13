// Compuerta de carga del Mac (orden del Líder, 28-11): antes de lanzar e2e o la suite completa se mide la
// CPU libre y la memoria libre; si el Mac está saturado se espera y se vuelve a medir, y si no se libera no
// se lanza nada. Nunca mata procesos. Mide con `top` (SEGUNDA muestra) y `memory_pressure`; el promedio de
// carga del sistema NO sirve: lo inflan las esperas de disco.
// Sin vía para saltarla: solo se omite en CI o fuera de macOS (donde estas herramientas no existen).
import { execFile } from "node:child_process";
import { promisify } from "node:util";

export const CPU_LIBRE_MIN = 40;
export const MEM_LIBRE_MIN = 25;
export const INTENTOS = 4;
export const ESPERA_MS = 600_000;
/** `top -l 2 -s 2`: dos muestras separadas por 2 s; la primera es el acumulado desde el arranque y no sirve. */
const TOPE_COMANDO_MS = 60_000;

const aNumero = (txt) => Number(txt.replace(",", "."));

/** % de CPU libre de la ÚLTIMA línea «CPU usage» de `top` (la segunda muestra); null si no se puede leer. */
export function leerCpuLibre(salidaTop) {
  if (typeof salidaTop !== "string") return null;
  const lineas = salidaTop.split("\n").filter((l) => l.includes("CPU usage"));
  const ultima = lineas.at(-1);
  if (ultima === undefined) return null;
  const m = /([\d.,]+)%\s*idle/.exec(ultima);
  if (m === null) return null;
  const n = aNumero(m[1]);
  return Number.isFinite(n) ? n : null;
}

/** % de memoria libre de `memory_pressure` («System-wide memory free percentage: N%»); null si no se puede leer. */
export function leerMemoriaLibre(salidaMemoryPressure) {
  if (typeof salidaMemoryPressure !== "string") return null;
  const m = /System-wide memory free percentage:\s*([\d.,]+)%/.exec(salidaMemoryPressure);
  if (m === null) return null;
  const n = aNumero(m[1]);
  return Number.isFinite(n) ? n : null;
}

const legible = (v) => typeof v === "number" && Number.isFinite(v);

/** Un valor ilegible NO es pasar. */
export function decidir({ cpuLibre, memLibre }) {
  if (!legible(cpuLibre) || !legible(memLibre)) return { pasa: false, motivo: "medición ilegible" };
  if (cpuLibre < CPU_LIBRE_MIN) return { pasa: false, motivo: `CPU libre bajo el mínimo (${CPU_LIBRE_MIN} %)` };
  if (memLibre < MEM_LIBRE_MIN) return { pasa: false, motivo: `memoria libre bajo el mínimo (${MEM_LIBRE_MIN} %)` };
  return { pasa: true, motivo: "" };
}

const dos = (n) => String(n).padStart(2, "0");
const hora = (d) => `${dos(d.getHours())}:${dos(d.getMinutes())}:${dos(d.getSeconds())}`;
const mostrar = (v) => (legible(v) ? `${v} %` : "ilegible");
const dormirDeVerdad = (ms) => new Promise((ok) => setTimeout(ok, ms));

/**
 * Mide hasta `intentos` veces, esperando `esperaMs` entre una y otra (no después de la última).
 * `medir` devuelve {cpuLibre, memLibre}; si lanza o devuelve algo ilegible, la medición cuenta como fallida.
 */
export async function esperarCompuerta({
  medir,
  dormir = dormirDeVerdad,
  intentos = INTENTOS,
  esperaMs = ESPERA_MS,
  log = console.log,
  ahora = () => new Date(),
}) {
  for (let i = 1; i <= intentos; i++) {
    let medicion = { cpuLibre: null, memLibre: null };
    let error = "";
    try {
      medicion = (await medir()) ?? medicion;
    } catch (e) {
      error = ` · error al medir: ${e instanceof Error ? e.message : String(e)}`;
    }
    log(`compuerta ${hora(ahora())} · CPU libre ${mostrar(medicion.cpuLibre)} · memoria libre ${mostrar(medicion.memLibre)}${error}`);
    if (decidir(medicion).pasa) {
      log("compuerta: PASA");
      return { pasa: true, mediciones: i };
    }
    if (i < intentos) await dormir(esperaMs);
  }
  log(`compuerta: NO PASA tras ${intentos} mediciones; no se lanza`);
  return { pasa: false, mediciones: intentos };
}

const ejecutar = promisify(execFile);

/** Medición real (solo macOS). */
export async function medirSistema() {
  const top = await ejecutar("top", ["-l", "2", "-n", "0", "-s", "2"], { timeout: TOPE_COMANDO_MS });
  const mem = await ejecutar("memory_pressure", [], { timeout: TOPE_COMANDO_MS });
  return { cpuLibre: leerCpuLibre(top.stdout), memLibre: leerMemoriaLibre(mem.stdout) };
}

/** Por qué no se mide (CI o un sistema que no es macOS); null si hay que medir. */
export function motivoDeOmision({ env, platform }) {
  if (env.CI !== undefined) return "CI definido";
  if (platform !== "darwin") return `sistema ${platform}, no macOS`;
  return null;
}

/**
 * La compuerta completa: omite en CI y fuera de macOS; si no pasa, llama a `salir(1)` (por omisión
 * process.exit) sin lanzar nada.
 */
export async function exigirCompuerta({
  env = process.env,
  platform = process.platform,
  medir = medirSistema,
  dormir = dormirDeVerdad,
  log = console.log,
  salir = (codigo) => process.exit(codigo),
  ahora,
} = {}) {
  const motivo = motivoDeOmision({ env, platform });
  if (motivo !== null) {
    log(`compuerta: omitida (${motivo}), no se mide`);
    return;
  }
  const r = await esperarCompuerta({ medir, dormir, log, ahora });
  if (!r.pasa) salir(1);
}

// --- Suite completa contra focalizada (vitest) ---
/** Filtros que equivalen a toda la suite unitaria (su carpeta raíz). */
const RAICES_COMPLETAS = new Set(["tests/unit", "tests", "."]);
/** Opciones de vitest que traen su valor en el argumento siguiente. */
const OPCIONES_CON_VALOR = new Set(["-c", "--config", "-r", "--root", "--reporter", "--outputFile", "--project", "--dir", "--mode", "--environment", "--pool", "--shard", "--exclude"]);
/** Opciones que acotan lo que corre: la corrida es focalizada. */
const OPCIONES_FOCALIZADAS = ["-t", "--testNamePattern", "--changed", "--related"];
const COMANDOS = new Set(["run", "watch", "dev", "bench", "list"]);

const normalizar = (f) => f.replace(/^\.\//, "").replace(/\/+$/, "");

/** true si `argv` (process.argv de vitest) corre la suite completa: sin filtros de archivo ni de nombre. */
export function esSuiteCompleta(argv) {
  const args = argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith("-")) {
      const nombre = a.split("=")[0];
      if (OPCIONES_FOCALIZADAS.includes(nombre)) return false;
      const conValor = OPCIONES_CON_VALOR.has(nombre) || /^--coverage\./.test(nombre);
      if (conValor && !a.includes("=")) i++;
      continue;
    }
    if (COMANDOS.has(a) && i === args.indexOf(a)) continue;
    if (!RAICES_COMPLETAS.has(normalizar(a))) return false; // un archivo, una subcarpeta, un texto, `related`…
  }
  return true;
}
