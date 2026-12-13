// HOJA-SEC M1 · el formato del id de la especie (`?especie=`) se valida ANTES de la base: los ids de instrumento son cuid
// (minúsculas y dígitos, 25 caracteres); se acepta 20 a 32 y nada más. Lo demás es «no encontrada» sin consultar. Datos inventados.
import type { PrismaClient } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { leerEspecie } from "@/operar/hoja/leer";
import { esIdDeInstrumento, LARGO_MAXIMO_ID, LARGO_MINIMO_ID } from "@/operar/hoja/id";

const CUID = "cm0000000000000000000id01";
const HOY = new Date("2027-06-15T00:00:00.000Z");

describe("esIdDeInstrumento", () => {
  it("acepta un cuid y los bordes del largo (20 y 32)", () => {
    expect([LARGO_MINIMO_ID, LARGO_MAXIMO_ID]).toEqual([20, 32]);
    expect(esIdDeInstrumento(CUID)).toBe(true);
    expect(esIdDeInstrumento("a".repeat(20))).toBe(true);
    expect(esIdDeInstrumento("0".repeat(32))).toBe(true);
  });

  it.each([
    ["19 caracteres", "a".repeat(19)],
    ["33 caracteres", "a".repeat(33)],
    ["un megabyte", "a".repeat(1_000_000)],
    ["vacío", ""],
    ["mayúsculas", CUID.toUpperCase()],
    ["un guion", `${CUID.slice(0, 10)}-${CUID.slice(11)}`],
    ["una comilla (SQL)", `${CUID.slice(0, 20)}'; --`],
    ["un salto de línea al final", `${CUID}\n`],
    ["espacios alrededor", ` ${CUID} `],
    ["un porcentaje", `${CUID.slice(0, 20)}%00abc`],
    ["unicode (ñ)", `${CUID.slice(0, 20)}ñññññ`],
    ["un emoji", `${CUID.slice(0, 20)}😀😀😀`],
    ["cirílico que parece latino", `${CUID.slice(0, 20)}аааааа`],
    ["__proto__", "__proto__"],
  ])("rechaza %s", (_nombre, id) => {
    expect(esIdDeInstrumento(id)).toBe(false);
  });

  it.each([["null", null], ["undefined", undefined], ["un número", 12345678901234567890], ["un arreglo", [CUID]], ["un objeto", { id: CUID }], ["un bigint", 10n]])(
    "rechaza %s (no es texto)",
    (_nombre, valor) => {
      expect(esIdDeInstrumento(valor)).toBe(false);
    },
  );
});

describe("leerEspecie · un id con formato inválido no llega a la base", () => {
  it.each(["no-existe-hoja", "", "a".repeat(33), `${CUID}'`, "ID-EN-MAYUSCULAS-0000000"])("«%s»: null y sin transacción", async (id) => {
    const transaccion = vi.fn().mockResolvedValue("no debió llamarse");
    const base = { $transaction: transaccion } as unknown as PrismaClient;
    expect(await leerEspecie(base, { rol: "DUENO" }, id, HOY)).toBeNull();
    expect(transaccion).not.toHaveBeenCalled();
  });

  it("un id válido sí abre la transacción", async () => {
    const transaccion = vi.fn().mockResolvedValue(null);
    await leerEspecie({ $transaction: transaccion } as unknown as PrismaClient, { rol: "DUENO" }, CUID, HOY);
    expect(transaccion).toHaveBeenCalledTimes(1);
  });
});
