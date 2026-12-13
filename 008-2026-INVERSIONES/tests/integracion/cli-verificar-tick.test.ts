// scripts/verificar-tick.ts como proceso contra la base de PRUEBAS: cuenta, por rango, los cierres vigentes desde 2025-01-01 y el
// porcentaje que es múltiplo del paso del tick. Sale 0 si todos los rangos cumplen (100 %), 3 si alguno baja y 1 si falla (sin base).
// La consola lleva SOLO conteos y porcentajes: ni la especie, ni un precio, ni una fecha, ni la URL de la base. La base de pruebas es
// compartida: se mide ANTES y DESPUÉS de sembrar y se comparan las diferencias. Especie y cierres inventados (FICTICIA, 2027).
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POR_CLI_MS, comprobar as comprobarSalida, correr as correrCli, entornoMinimo, type Salida } from "../ayudas/cli";
import { limpiarEspecies } from "./apoyo/limpiar-especies";

const db = new PrismaClient();
const URL_BASE = process.env.DATABASE_URL ?? "";
const corrida = Date.now().toString(36).toUpperCase().slice(-6);
const NEMO = `TICK${corrida}`;
const SCRIPT = "verificar-tick.ts";
const dia = (iso: string) => new Date(`${iso}T00:00:00Z`);
// Un cierre por rango, todos en el tick; después, uno que NO es múltiplo del paso de 5.
const EN_EL_TICK = ["4795", "7340", "25660", "150040"] as const;
const FUERA_DEL_TICK = "4797";
const NUNCA = [NEMO, ...EN_EL_TICK, FUERA_DEL_TICK, URL_BASE, "postgresql://"];

const correr = (extra: Record<string, string> = { DATABASE_URL: URL_BASE }): Salida => correrCli(SCRIPT, [], entornoMinimo(extra));

interface Linea { readonly cierres: number; readonly multiplos: number }
function leer(s: Salida): Linea[] {
  const lineas = s.texto.split("\n").filter((l) => l.startsWith("rango "));
  expect(lineas.length, s.texto).toBe(4);
  return lineas.map((l) => {
    const m = /cierres (\d+) · múltiplos (\d+)/.exec(l);
    if (m === null) throw new Error(`línea sin conteos: ${l}`);
    return { cierres: Number(m[1]), multiplos: Number(m[2]) };
  });
}

let instrumentoId = "";
beforeAll(async () => {
  const nombre = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!nombre.endsWith("_test")) throw new Error(`Se negó a correr sobre «${nombre}»`);
  instrumentoId = (await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico: NEMO, nombre: "FICTICIA del verificador de tick" } })).id;
});
afterAll(async () => {
  await limpiarEspecies(db, { instrumentos: [instrumentoId], cargas: [] });
  await db.$disconnect();
});

describe("verificar-tick como proceso", { timeout: 6 * POR_CLI_MS }, () => {
  it("con cierres en el tick, cada rango suma uno y todos son múltiplos; con uno fuera del tick, el rango baja y sale con 3", async () => {
    const antes = correr();
    expect([0, 3], antes.texto).toContain(antes.codigo);
    const base = leer(antes);

    await db.precioCierre.createMany({
      data: EN_EL_TICK.map((precio, i) => ({ instrumentoId, fecha: dia(`2027-03-0${i + 1}`), precio: new Prisma.Decimal(precio), fuente: "yahoo", estado: "NO_VERIFICADO" as const })),
    });
    const conTick = correr();
    comprobarSalida(conTick, antes.codigo ?? -1, "rango 1 · menos de 5.000 · paso 5", NUNCA);
    // TICK-REV B2/M3: el reporte cierra con los inválidos, la fracción de enteros sobre el total y un resultado con nombre.
    expect(conTick.texto).toMatch(/^precios inválidos: \d+$/m);
    expect(conTick.texto).toMatch(/^cierres enteros sobre el total: \d+ de \d+ · \d+\.\d\d %$/m);
    expect(conTick.texto).toMatch(/^resultado · (CUMPLE|NO_CUMPLE)$/m);
    leer(conTick).forEach((l, i) => {
      expect(l.cierres - base[i]!.cierres, `rango ${i + 1}`).toBe(1);
      expect(l.multiplos - base[i]!.multiplos, `rango ${i + 1}`).toBe(1);
    });

    await db.precioCierre.create({ data: { instrumentoId, fecha: dia("2027-03-09"), precio: new Prisma.Decimal(FUERA_DEL_TICK), fuente: "yahoo", estado: "NO_VERIFICADO" } });
    const roto = correr();
    comprobarSalida(roto, 3, "resultado · NO_CUMPLE", NUNCA);
    const l = leer(roto)[0]!;
    expect(l.cierres - base[0]!.cierres).toBe(2);
    expect(l.multiplos - base[0]!.multiplos).toBe(1);
  });

  it("solo cuenta los cierres vigentes desde 2025-01-01: uno de 2024 y uno retirado no suman", async () => {
    const antes = leer(correr());
    await db.precioCierre.create({ data: { instrumentoId, fecha: dia("2024-12-31"), precio: new Prisma.Decimal("4001"), fuente: "yahoo", estado: "NO_VERIFICADO" } });
    await db.precioCierre.create({ data: { instrumentoId, fecha: dia("2027-04-01"), precio: new Prisma.Decimal("4003"), fuente: "yahoo", estado: "NO_VERIFICADO", reemplazadoEn: new Date("2027-04-02T05:00:00Z") } });
    const despues = leer(correr());
    expect(despues).toEqual(antes);
  });

  it("sin poder abrir la base sale con 1, dice solo el nombre del error y no lleva la URL", () => {
    const url = "postgresql://nadie:clave-ficticia@127.0.0.1:1/ninguna_test";
    const s = correr({ DATABASE_URL: url });
    comprobarSalida(s, 1, "La verificación del tick falló", [...NUNCA, url, "clave-ficticia", "nadie"]);
  });
});
