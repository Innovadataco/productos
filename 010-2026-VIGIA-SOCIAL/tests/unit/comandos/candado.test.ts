/** El plazo de los candados y su traducción. Contra la base real: tests/integracion. */
import { describe, expect, test, vi } from "vitest";
import { bajaEnTransaccion } from "@/comandos/baja";
import { CUENTAS_OCUPADAS, ponerPlazoDeCandado, traduciendoOcupado } from "@/comandos/candado";
import { ErrorComando } from "@/comandos/errores";

const conPropiedades = (propiedades: object, mensaje = "fallo inventado") =>
  Object.assign(new Error(mensaje), propiedades);
const falla = (error: unknown) => async (): Promise<never> => Promise.reject(error);
const CRUDO = "Raw query failed. Code: `55P03`. Message: `canceling statement due to lock timeout`";

const OCUPADOS = [
  ["meta.code", conPropiedades({ meta: { code: "55P03" } })],
  ["P2010 con meta.code", conPropiedades({ code: "P2010", meta: { code: "55P03" } })],
  ["P2010 con el código solo en el mensaje", conPropiedades({ code: "P2010" }, CRUDO)],
] as const;

const OTROS = [
  ["otro código de PostgreSQL", conPropiedades({ code: "P2010", meta: { code: "40P01" } })],
  ["otro código de PostgreSQL que menciona 55P03", conPropiedades({ code: "P2010", meta: { code: "23505" } }, CRUDO)],
  ["otro código de Prisma", conPropiedades({ code: "P2028" }, CRUDO)],
  ["un error sin código que menciona 55P03", new Error(CRUDO)],
  ["un P2010 que nombra 55P03 fuera del código", conPropiedades({ code: "P2010" }, "valor inventado 55P03")],
  ["null", null],
  ["un texto", "55P03"],
] as const;

describe("ponerPlazoDeCandado", () => {
  test("fija 2 s solo para la transacción", async () => {
    const $queryRaw = vi.fn(async (_partes: TemplateStringsArray) => []);
    await ponerPlazoDeCandado({ $queryRaw } as never);
    expect($queryRaw.mock.calls.map(([partes]) => partes.join("?"))).toEqual(["SET LOCAL lock_timeout = '2s'"]);
  });
});

describe("traduciendoOcupado", () => {
  test("el mensaje de las cuentas es el acordado", () => {
    expect(CUENTAS_OCUPADAS).toBe(
      "Hay otra operación en curso sobre las cuentas: no se cambió nada. Repita en unos segundos. " +
        "Si vuelve a pasar, siga «Comando ocupado» en AGENTS.md.",
    );
  });

  test("devuelve el resultado del trabajo", async () => {
    await expect(traduciendoOcupado(async () => 7)).resolves.toBe(7);
  });

  test.each(OCUPADOS)("traduce %s", async (_caso, error) => {
    const resultado = traduciendoOcupado(falla(error));
    await expect(resultado).rejects.toBeInstanceOf(ErrorComando);
    await expect(resultado).rejects.toThrow(CUENTAS_OCUPADAS);
  });

  test("acepta un mensaje propio", async () => {
    await expect(traduciendoOcupado(falla(OCUPADOS[0][1]), "Mensaje propio.")).rejects.toThrow("Mensaje propio.");
  });

  test.each(OTROS)("deja pasar tal cual %s", async (_caso, error) => {
    await expect(traduciendoOcupado(falla(error))).rejects.toBe(error);
  });
});

describe("bajaEnTransaccion con la fila ocupada", () => {
  test("pone el plazo antes de escribir y conserva su mensaje", async () => {
    const pasos: string[] = [];
    const tx = {
      $queryRaw: vi.fn(async (partes: TemplateStringsArray) => {
        const sql = partes.join("?");
        pasos.push(sql);
        return sql.includes("pg_roles")
          ? [{ actual: "vs010_migrador", sesion: "vs010_migrador", rolsuper: false, rolbypassrls: false }]
          : [];
      }),
      $executeRaw: vi.fn(async () => {
        pasos.push("escritura");
        throw OCUPADOS[1][1];
      }),
    };
    await expect(bajaEnTransaccion(tx as never, "cccccccc-cccc-cccc-cccc-cccccccccccc")).rejects.toThrow(
      "La fila del cliente está ocupada por otra operación: no se cambió nada. Repita la baja.",
    );
    expect(pasos.slice(-2)).toEqual(["SET LOCAL lock_timeout = '2s'", "escritura"]);
  });
});
