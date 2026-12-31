/** El repositorio del estado de lectura contra una base falsa. */
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { crearRepositorioEstado } from "@/gasto/estado";
import type { EstadoCiclo } from "@/gasto/freno";
import { MOTIVOS_DE_PAUSA } from "@/gasto/pausa";
import { crearBaseFalsa } from "./apoyo/base-falsa";

const INICIAL: EstadoCiclo = { pausa: { fallas: 0, hasta: null, motivo: null }, freno: null };
const LLENO: EstadoCiclo = {
  pausa: { fallas: 4, hasta: new Date("2030-01-02T11:00:00.000Z"), motivo: "caida" },
  freno: { dia: "2030-01-02", sondeos: 2, proximo: new Date("2030-01-02T12:00:00.000Z") },
};

describe("repositorio del estado", () => {
  test("sin nada guardado es el inicial", async () => {
    expect(await crearRepositorioEstado(crearBaseFalsa().para("a")).leer()).toEqual(INICIAL);
  });

  test.each([LLENO, INICIAL])("lo guardado vuelve igual, desde otra instancia (%#)", async (estado) => {
    const base = crearBaseFalsa();
    await crearRepositorioEstado(base.para("a")).guardar(LLENO);
    await crearRepositorioEstado(base.para("a")).guardar(estado);
    expect(await crearRepositorioEstado(base.para("a")).leer()).toEqual(estado);
    expect(await crearRepositorioEstado(base.para("b")).leer()).toEqual(INICIAL);
  });

  test("la lista de motivos del CHECK es la del código", () => {
    const sql = readFileSync(new URL("../../../prisma/migrations/0041_estado_x/migration.sql", import.meta.url), "utf8");
    const lista = /motivo IN \(([^)]*)\)/.exec(sql)?.[1] ?? "";
    expect([...lista.matchAll(/'([a-z_]+)'/g)].map((m) => m[1])).toEqual([...MOTIVOS_DE_PAUSA]);
  });
});
