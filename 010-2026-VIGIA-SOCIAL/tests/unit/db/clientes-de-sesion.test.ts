/** Los clientes de una sesión: a la base va la huella y la respuesta se estrecha. */
import { createHash } from "node:crypto";
import { describe, expect, test, vi } from "vitest";
import { clientesDeToken } from "@/db/clientes-de-sesion";
import { RespuestaDeSesionInesperada } from "@/db/respuesta";
import { nuevoToken } from "@/sesion/token";

const ID = "11111111-1111-1111-1111-111111111111";

function baseCon(respuesta: unknown) {
  const llamadas: Array<{ sql: string; valores: unknown[] }> = [];
  const $queryRaw = vi.fn(async (partes: TemplateStringsArray, ...valores: unknown[]) => {
    llamadas.push({ sql: partes.join("?"), valores });
    return respuesta;
  });
  return { llamadas, $queryRaw, db: { $queryRaw } as never };
}

describe("clientesDeToken", () => {
  test("manda la huella, nunca el token, y devuelve solo id y nombre", async () => {
    const token = nuevoToken();
    const { db, llamadas } = baseCon([{ id: ID, nombre: "Cliente Ficticio", sobra: "x" }]);

    await expect(clientesDeToken(token, db)).resolves.toEqual([{ id: ID, nombre: "Cliente Ficticio" }]);

    expect(llamadas[0]!.sql).toContain("public.vs010_sesion_clientes(?::bytea)");
    expect(llamadas[0]!.valores).toEqual([createHash("sha256").update(token, "utf8").digest()]);
  });

  test("admite varios y ninguno", async () => {
    const dos = [{ id: ID, nombre: "A" }, { id: ID, nombre: "B" }];
    await expect(clientesDeToken(nuevoToken(), baseCon(dos).db)).resolves.toEqual(dos);
    await expect(clientesDeToken(nuevoToken(), baseCon([]).db)).resolves.toEqual([]);
  });

  test("un token mal formado no llega a la base", async () => {
    const { db, $queryRaw } = baseCon([]);
    await expect(clientesDeToken("corto", db)).resolves.toEqual([]);
    expect($queryRaw).not.toHaveBeenCalled();
  });

  test.each([
    ["no es lista", {}],
    ["fila nula", [null]],
    ["id que no es uuid", [{ id: "x", nombre: "A" }]],
    ["sin nombre", [{ id: ID, nombre: null }]],
    ["nombre vacío", [{ id: ID, nombre: "" }]],
  ])("falla cerrado: %s", async (_caso, respuesta) => {
    await expect(clientesDeToken(nuevoToken(), baseCon(respuesta).db)).rejects.toBeInstanceOf(RespuestaDeSesionInesperada);
  });
});
