/** El agente como proceso REAL: señales y código de salida de verdad, sin dobles. */
import { spawn, type ChildProcess } from "node:child_process";
import { delimiter, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, test } from "vitest";

const RAIZ = fileURLToPath(new URL("../../..", import.meta.url));
const SEGUNDOS_MAXIMOS = 20;
const MS_POR_SEGUNDO = 1e3;
const TIEMPO_MAXIMO_MS = SEGUNDOS_MAXIMOS * MS_POR_SEGUNDO;

const vivos: ChildProcess[] = [];

function lanzar(env: Record<string, string>) {
  // `detached`: tsx crea un nieto; con grupo propio se puede limpiar todo si la prueba falla.
  const hijo = spawn("node_modules/.bin/tsx", ["src/agente/principal.ts"], {
    cwd: RAIZ,
    detached: true,
    env: {
      ...process.env,
      PATH: `${dirname(process.execPath)}${delimiter}${process.env.PATH ?? ""}`,
      VIGIA_PUERTO: "",
      VIGIA_NIVEL_LOG: "",
      ...env,
    },
  });
  vivos.push(hijo);
  let salida = "";
  let errores = "";
  const fin = new Promise<{ codigo: number | null; senal: NodeJS.Signals | null }>((resolver) => {
    hijo.on("close", (codigo, senal) => resolver({ codigo, senal }));
  });
  const arranco = new Promise<void>((resolver, rechazar) => {
    hijo.stdout?.on("data", (trozo) => {
      salida += trozo;
      if (salida.includes('"agente arrancó"')) resolver();
    });
    hijo.on("close", (codigo) => rechazar(new Error(`terminó sin arrancar (código ${codigo}): ${errores}`)));
  });
  arranco.catch(() => {});
  hijo.stderr?.on("data", (trozo) => (errores += trozo));
  const lineas = () => salida.trim().split("\n").map((linea) => JSON.parse(linea) as Record<string, unknown>);
  return { hijo, fin, arranco, lineas };
}

describe("proceso agente", () => {
  afterEach(() => {
    for (const hijo of vivos.splice(0)) {
      try {
        if (hijo.pid) process.kill(-hijo.pid, "SIGKILL");
      } catch {
        // El grupo ya terminó: es lo normal.
      }
    }
  });

  test(
    "arranca, y con SIGTERM se apaga limpio con código 0",
    async () => {
      const agente = lanzar({});
      await agente.arranco;
      agente.hijo.kill("SIGTERM");
      expect(await agente.fin).toEqual({ codigo: 0, senal: null });
      expect(agente.lineas().at(-1)).toMatchObject({ nivel: "info", msg: "agente apagado", senal: "SIGTERM" });
    },
    TIEMPO_MAXIMO_MS,
  );

  test(
    "con un entorno inválido sale con código 1 y deja el motivo en el registro",
    async () => {
      const agente = lanzar({ VIGIA_NIVEL_LOG: "raro" });
      expect(await agente.fin).toEqual({ codigo: 1, senal: null });
      expect(agente.lineas()).toMatchObject([
        { nivel: "error", msg: "agente no pudo arrancar", error: expect.stringContaining("VIGIA_NIVEL_LOG") },
      ]);
    },
    TIEMPO_MAXIMO_MS,
  );
});
