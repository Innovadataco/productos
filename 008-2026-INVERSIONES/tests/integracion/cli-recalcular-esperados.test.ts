// INV-SPEC-18 · F3a (ROJO) · scripts/recalcular-esperados.ts como proceso contra la base de PRUEBAS (mismo patrón que cli-decretos.test.ts): ensayo por omisión (no escribe y dice
// qué haría con la huella `[esperados] origen=cli …`), `--aplicar` escribe, salida 0 en éxito, ≠ 0 con `codigo=<CODIGO>` en la huella ante un error, 2 ante un argumento que no
// conoce, e idempotente. Nunca imprime nemotécnicos, ids ni valores (ni la URL de la base). Estado: verde desde la F3b (el CLI y la tabla `movimiento_esperado` existen).
// Contrato de salida: 0 bien · 1 error (con codigo=<CODIGO>) · 2 uso. F3c: con una base inalcanzable el código es BASE_NO_DISPONIBLE (no ERROR_INTERNO).
// El CLI recalcula TODAS las especies con decreto de la base de pruebas (no acepta una especie): los conteos se comparan como «al menos» y la prueba de la especie propia se hace
// por su fila. Datos inventados; las órdenes y los decretos de la siembra entran por la importación real de Trii y por guardarDecretos (con el recálculo apagado).
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POR_CLI_MS, comprobar as comprobarSalida, correr as correrCli, entornoMinimo, type Salida } from "../ayudas/cli";
import { comprarAcciones, crearDueno, exigirBasePruebas, fechasPasadas, guardarCuotas, masDias } from "./apoyo/esperados-siembra";

const db = new PrismaClient();
const URL_BASE = process.env.DATABASE_URL ?? "";
const corrida = Date.now().toString(36).toUpperCase().slice(-6);
const NEMO = `FCLI${corrida}`;
const VALOR = "4.291731";
const SCRIPT = "recalcular-esperados.ts";
const HUELLA = /^\[esperados\] origen=cli nuevos=(\d+) versiones=(\d+) anulados=(\d+) sin_cambios=(\d+) provisionales=(\d+) revisar=(\d+) codigo=(OK|[A-Z][A-Z0-9_]*)$/m;
let instrumentoId = "";

// Lo que el CLI no debe imprimir nunca. Los ids (cuid) los quita la ayuda antes de buscar datos, así que el id propio se comprueba aparte, en el texto crudo.
const nunca = (): string[] => [NEMO, VALOR, "429.17", "4.2917", URL_BASE, "postgresql://", "inversiones_dev"];
const correr = (args: readonly string[], extra: Record<string, string> = {}): Salida => correrCli(SCRIPT, args, entornoMinimo({ DATABASE_URL: URL_BASE, ...extra }));
const comprobar = (s: Salida, codigo: number, esperado: string) => {
  comprobarSalida(s, codigo, esperado, nunca());
  expect(s.texto, "el id de la especie").not.toContain(instrumentoId);
};
const conteos = (s: Salida) => {
  const m = HUELLA.exec(s.texto);
  expect(m, `no hay huella en la salida: ${s.texto}`).not.toBeNull();
  const [, nuevos, versiones, anulados, sinCambios, provisionales, revisar, codigo] = m!;
  return { nuevos: Number(nuevos), versiones: Number(versiones), anulados: Number(anulados), sinCambios: Number(sinCambios), provisionales: Number(provisionales), revisar: Number(revisar), codigo };
};
// Las lecturas toleran la tabla ausente (por si la base de pruebas aún no tiene la migración) para que el fallo sea el del CLI y no el de su preparación.
const hayTabla = async (): Promise<boolean> => (await db.$queryRawUnsafe<{ ok: boolean }[]>("SELECT to_regclass('public.movimiento_esperado') IS NOT NULL AS ok"))[0]!.ok;
const filasPropias = async (): Promise<{ version: number; estado: string; cantidad: string }[]> =>
  !(await hayTabla()) ? [] : db.$queryRawUnsafe(`SELECT version::int AS version, estado::text AS estado, cantidad::text AS cantidad FROM movimiento_esperado WHERE "instrumentoId" = '${instrumentoId}' ORDER BY version`);
const totalFilas = async (): Promise<number> => (!(await hayTabla()) ? 0 : (await db.$queryRawUnsafe<{ n: number }[]>("SELECT count(*)::int AS n FROM movimiento_esperado"))[0]!.n);

beforeAll(async () => {
  await exigirBasePruebas(db);
  const dueno = await crearDueno(db, `cli-esperados-${corrida.toLowerCase()}`);
  await comprarAcciones(db, dueno, [{ nemotecnico: NEMO, cantidad: 100, fecha: masDias(new Date(), -100) }], `cli-${corrida}`);
  instrumentoId = (await db.instrumento.findFirstOrThrow({ where: { nemotecnico: NEMO } })).id;
  const r = await guardarCuotas(db, dueno, new Map([[NEMO, instrumentoId]]), [{ especie: NEMO, valor: VALOR, fechas: fechasPasadas() }], async () => undefined);
  if (r.estado !== "APLICADO") throw new Error("La siembra del decreto ficticio no se aplicó");
});
afterAll(async () => {
  await db.$disconnect();
});

describe("recalcular-esperados como proceso", { timeout: 12 * POR_CLI_MS }, () => {
  it("uso (2): un argumento que no conoce, uno suelto o una opción repetida salen con 2 y la ayuda, sin tocar la base", async () => {
    const antes = await totalFilas();
    for (const args of [["--desconocido"], ["suelto"], ["--aplicar", "--aplicar"], ["--especie", NEMO], ["--"]]) {
      const s = correr(args);
      comprobar(s, 2, "Uso: npx tsx scripts/recalcular-esperados.ts [--aplicar]");
      expect(s.texto, args.join(" ")).not.toMatch(/codigo=OK/);
    }
    expect(await totalFilas()).toBe(antes);
  });

  it("ensayo (0, no escribe): imprime la huella con origen=cli y los conteos de lo que HARÍA, y la tabla queda igual", async () => {
    const antes = await totalFilas();
    expect(await filasPropias()).toEqual([]);
    const s = correr([]);
    comprobar(s, 0, "[esperados] origen=cli");
    const c = conteos(s);
    expect(c.codigo).toBe("OK");
    expect(c.nuevos, "el decreto sembrado debería salir como un esperado nuevo").toBeGreaterThanOrEqual(1);
    expect(await filasPropias()).toEqual([]);
    expect(await totalFilas()).toBe(antes);
  });

  it("--aplicar (0): escribe el esperado de la especie y lo dice con la misma huella; repetir no escribe nada (idempotente) y el ensayo posterior tampoco tiene nada que hacer", async () => {
    const s = correr(["--aplicar"]);
    comprobar(s, 0, "[esperados] origen=cli");
    expect(conteos(s)).toMatchObject({ codigo: "OK" });
    expect(conteos(s).nuevos).toBeGreaterThanOrEqual(1);
    expect(await filasPropias()).toEqual([{ version: 1, estado: "ESPERADO", cantidad: "100" }]);

    const despues = await totalFilas();
    const otra = correr(["--aplicar"]);
    comprobar(otra, 0, "[esperados] origen=cli");
    expect(conteos(otra)).toMatchObject({ nuevos: 0, versiones: 0, anulados: 0, codigo: "OK" });
    expect(await totalFilas()).toBe(despues);
    expect(conteos(correr([]))).toMatchObject({ nuevos: 0, versiones: 0, anulados: 0, codigo: "OK" });
  });

  it("error (≠ 0): con una base inalcanzable sale con 1 y la huella lleva codigo=<CODIGO> (no OK), sin la URL, la clave ni el mensaje del error", () => {
    const mala = "postgresql://usuario-ficticio:clave-ficticia-xyz@127.0.0.1:1/base_ficticia?schema=public&connect_timeout=2";
    for (const args of [[], ["--aplicar"]]) {
      const s = correrCli(SCRIPT, args, entornoMinimo({ DATABASE_URL: mala }));
      expect(s.codigo, s.texto).toBe(1);
      const m = HUELLA.exec(s.texto);
      expect(m, `no hay huella con código: ${s.texto}`).not.toBeNull();
      expect(m![7]).not.toBe("OK");
      expect(m![7], "una base inalcanzable se diagnostica como BASE_NO_DISPONIBLE, no como ERROR_INTERNO (M4)").toBe("BASE_NO_DISPONIBLE");
      expect([m![1], m![2], m![3]], "un fallo no afirma que escribió algo").toEqual(["0", "0", "0"]);
      for (const dato of ["clave-ficticia-xyz", "usuario-ficticio", "base_ficticia", "127.0.0.1", "postgresql://", "Can't reach", NEMO, instrumentoId]) expect(s.texto, dato).not.toContain(dato);
    }
  });
});
