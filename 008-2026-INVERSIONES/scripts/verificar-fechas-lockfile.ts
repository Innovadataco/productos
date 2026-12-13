/**
 * Control de fechas del lockfile (solo lecturas: git show y el registro público de npm):
 *   npm run verificar:fechas-lockfile [-- <ref-base>] [--dias N]
 * Toda versión nueva respecto de la base (por omisión origin/main) debe llevar al menos 14 días publicada.
 * La lógica vive en scripts/control-fechas-lockfile.ts (probada sin red); aquí solo se cablea git y fetch.
 * Salida: 0 cumple · 1 hay versiones recientes o sin fecha · 2 uso o lockfile ilegible.
 */
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { promisify } from "node:util";
import { correrControlFechas } from "./control-fechas-lockfile";

const ejecutar = promisify(execFile);
const RUTA_EN_REPO = "008-2026-INVERSIONES/package-lock.json";
const REGISTRO = "https://registry.npmjs.org/";
const PLAZO_MS = 30_000;
const REINTENTOS = 3;
const PARALELO = 6;

const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function obtenerTiempos(paquete: string): Promise<Record<string, string>> {
  let ultimo: unknown = null;
  for (let intento = 1; intento <= REINTENTOS; intento++) {
    try {
      const res = await fetch(`${REGISTRO}${paquete.replace("/", "%2F")}`, {
        headers: { accept: "application/json" },
        redirect: "error",
        signal: AbortSignal.timeout(PLAZO_MS),
      });
      if (res.status === 404) throw new Error("404");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const cuerpo = (await res.json()) as { time?: Record<string, string> };
      if (!cuerpo.time) throw new Error("sin campo time");
      return cuerpo.time;
    } catch (e) {
      ultimo = e;
      if (e instanceof Error && e.message === "404") break;
      if (intento < REINTENTOS) await dormir(500 * 2 ** (intento - 1));
    }
  }
  throw ultimo instanceof Error ? ultimo : new Error("error");
}

correrControlFechas({
  argv: process.argv.slice(2),
  leerBase: async (ref) => {
    const { stdout } = await ejecutar("git", ["show", `${ref}:${RUTA_EN_REPO}`], { maxBuffer: 256 * 1024 * 1024 });
    return stdout;
  },
  leerNuevo: () => readFile(new URL("../package-lock.json", import.meta.url), "utf8"),
  obtenerTiempos,
  hoy: new Date(),
  salida: (l) => console.log(l),
  error: (l) => console.error(l),
  paralelo: PARALELO,
})
  .then((codigo) => {
    process.exitCode = codigo;
  })
  .catch((e: unknown) => {
    console.error(`El control de fechas falló: ${e instanceof Error ? e.name : "error"}`);
    process.exitCode = 2;
  });
