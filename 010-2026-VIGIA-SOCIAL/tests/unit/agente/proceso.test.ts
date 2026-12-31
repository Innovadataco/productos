/**
 * El agente como proceso REAL que no puede arrancar: código de salida de verdad, sin dobles. El arranque bueno necesita
 * la base: está en tests/integracion/arranque.test.ts.
 */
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
  const fin = new Promise<{ codigo: number | null; senal: NodeJS.Signals | null }>((resolver) => {
    hijo.on("close", (codigo, senal) => resolver({ codigo, senal }));
  });
  hijo.stdout?.on("data", (trozo) => (salida += trozo));
  const lineas = () => salida.trim().split("\n").map((linea) => JSON.parse(linea) as Record<string, unknown>);
  return { fin, lineas };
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

  test.each([
    ["no responde", "postgresql://vs010_agente:clave-inventada@127.0.0.1:1/vigia_test", /vs010_agente/],
    ["no está configurada", "", /DATABASE_URL.*vs010_agente/],
  ])(
    "si la base %s, se niega a arrancar con código 1 y sin mostrar la clave",
    async (_caso, url, motivo) => {
      const agente = lanzar({ DATABASE_URL: url });

      expect(await agente.fin).toEqual({ codigo: 1, senal: null });

      expect(agente.lineas()).toMatchObject([
        { nivel: "error", msg: "agente no pudo arrancar", error: expect.stringMatching(motivo) },
      ]);
      expect(JSON.stringify(agente.lineas())).not.toMatch(/clave-inventada|postgresql:/);
    },
    TIEMPO_MAXIMO_MS,
  );
});
