// Candado de `correr` (falsos.ts): un hijo que sale sin leer su stdin no puede dejar un EPIPE sin manejar.
// Defecto: hijo.stdin.end(input) sin manejador de 'error'; si el script sale antes de la escritura, vitest cuenta el EPIPE
// como error no manejado (ci-local 12b70bf19, paso 12). Aquí la carrera deja de serlo: la entrada (1 MiB) supera el búfer
// del pipe y el hijo cierra su descriptor 0, así que la escritura da EPIPE siempre.
import { EventEmitter } from "node:events";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";

const sustituto: { hijo: unknown } = vi.hoisted(() => ({ hijo: null }));
vi.mock("node:child_process", async (importarOriginal) => {
  const real = await importarOriginal<typeof import("node:child_process")>();
  return { ...real, spawn: (...a: Parameters<typeof real.spawn>) => (sustituto.hijo ? sustituto.hijo : real.spawn(...a)) };
});

import { carpetaTemporal, correr } from "./falsos";

const UN_MIB = "x".repeat(1024 * 1024);
const ENV = { PATH: process.env.PATH ?? "" };

function scriptQueCierraStdin(): string {
  const script = path.join(carpetaTemporal("epipe"), "cierra-stdin.sh");
  writeFileSync(script, 'exec 0<&-\necho salida-del-hijo\necho aviso >&2\nexit 7\n');
  return script;
}

afterEach(() => {
  sustituto.hijo = null;
});

describe("correr con un hijo que sale sin leer su stdin", () => {
  it("EPIPE no rompe: resuelve con el código y la salida del hijo", async () => {
    const r = await correr(scriptQueCierraStdin(), [], ENV, UN_MIB);
    expect(r).toEqual({ status: 7, stdout: "salida-del-hijo\n", stderr: "aviso\n" });
  });

  it("otro error de stdin no se traga: la promesa lo rechaza", async () => {
    const hijo = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough(), stdin: new PassThrough(), kill: vi.fn() });
    sustituto.hijo = hijo;
    const pendiente = correr("no-importa.sh", [], ENV, "datos");
    const fallo = Object.assign(new Error("fallo de disco simulado"), { code: "EIO" });
    hijo.stdin.emit("error", fallo);
    await expect(pendiente).rejects.toBe(fallo);
    expect(hijo.kill).toHaveBeenCalled();
  });
});
