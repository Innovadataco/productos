// INV-SPEC-18 · F3c (ROJO) · guardarPlan (src/esperados/guardar.ts) con un doble de la transacción que registra el ORDEN de lo que se le pide. Sin base.
// - B4 (security-review F3): `SET LOCAL lock_timeout` va ANTES de `pg_advisory_xact_lock`; si no, el candado espera sin tope propio (lo acota solo la transacción de 60 s).
// - B3 (database-review F3): al final se fuerza el disparador diferido por su NOMBRE (`SET CONSTRAINTS movimiento_esperado_retiro_sucesor IMMEDIATE`), no con ALL
//   (ALL también adelantaría cualquier otro disparador diferido de la transacción).
// - M4 (code-review F3): una violación de CHECK / NOT NULL / único que no es un choque es RESTRICCION_VIOLADA, y un error de conexión de Prisma, BASE_NO_DISPONIBLE;
//   ninguno repite el mensaje, que puede traer nemotécnicos, ids o valores. Un choque (P2002, P2034) sigue siendo CONFLICTO_CONCURRENTE y un desborde, VALOR_FUERA_DE_RANGO.
// Datos ficticios.
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { ErrorEsperados } from "@/esperados/errores";
import { guardarPlan } from "@/esperados/guardar";
import { claveDeEsperado, planificar, type EsperadoGuardado } from "@/esperados/planificar";
import { D, esperado } from "./apoyo";

interface Doble {
  readonly tx: never;
  /** Las sentencias en el orden en que se pidieron: SQL con «?» donde iría un parámetro, y los pasos de Prisma. */
  readonly log: string[];
}

/** Un cliente sin `$transaction` (guardarPlan escribe en él tal cual) que anota cada paso; `falla` hace lanzar a la inserción. */
function doble(falla?: unknown): Doble {
  const log: string[] = [];
  const tx = {
    $executeRaw: async (partes: TemplateStringsArray) => {
      log.push(partes.join("?").replace(/\s+/g, " ").trim());
      return 0;
    },
    movimientoEsperado: {
      groupBy: async () => (log.push("leer-versiones"), []),
      updateMany: async () => (log.push("retirar"), { count: 1 }),
      create: async () => {
        log.push("insertar");
        if (falla !== undefined) throw falla;
        return { id: "fict-id" };
      },
    },
  };
  return { tx: tx as never, log };
}

const nuevo = () => planificar([esperado()], []);
const conVersion = () => {
  const vigente: EsperadoGuardado = { ...esperado(), clave: claveDeEsperado(esperado()), version: 1 };
  return planificar([esperado({ valorPorAccion: D("11.5"), bruto: D("1150"), brutoCop: D("1150.00"), netoCop: D("1150.00") })], [vigente]);
};
const SQL = {
  tiempo: /^SET LOCAL lock_timeout = '10s'$/,
  candado: /^SELECT pg_advisory_xact_lock\(hashtext\(\?\)\)$/,
  restricciones: /^SET CONSTRAINTS movimiento_esperado_retiro_sucesor IMMEDIATE$/,
};
const indiceDe = (log: readonly string[], patron: RegExp): number => log.findIndex((l) => patron.test(l));

describe("guardarPlan · el orden de las sentencias", () => {
  it("lock_timeout ANTES del candado consultivo, y los dos antes de leer o escribir nada", async () => {
    const d = doble();
    await guardarPlan(d.tx, nuevo());
    const [tiempo, candado] = [indiceDe(d.log, SQL.tiempo), indiceDe(d.log, SQL.candado)];
    expect(tiempo, d.log.join(" | ")).toBeGreaterThanOrEqual(0);
    expect(candado, d.log.join(" | ")).toBeGreaterThanOrEqual(0);
    expect(tiempo).toBeLessThan(candado);
    expect(candado).toBeLessThan(d.log.indexOf("leer-versiones"));
    expect(candado).toBeLessThan(d.log.indexOf("insertar"));
  });

  it("el orden completo de un plan con una versión nueva: tiempo, candado, retirar, insertar y, al final, las restricciones", async () => {
    const d = doble();
    await guardarPlan(d.tx, conVersion());
    expect(d.log.map((l) => (SQL.tiempo.test(l) ? "tiempo" : SQL.candado.test(l) ? "candado" : SQL.restricciones.test(l) ? "restricciones" : l))).toEqual([
      "tiempo", "candado", "retirar", "insertar", "restricciones",
    ]);
  });

  it("SET CONSTRAINTS nombra el disparador de esperados, no ALL, y es la última sentencia", async () => {
    const d = doble();
    await guardarPlan(d.tx, nuevo());
    const restricciones = d.log.filter((l) => l.startsWith("SET CONSTRAINTS"));
    expect(restricciones).toEqual(["SET CONSTRAINTS movimiento_esperado_retiro_sucesor IMMEDIATE"]);
    expect(d.log.join("\n")).not.toMatch(/\bALL\b/);
    expect(d.log[d.log.length - 1]).toBe(restricciones[0]);
  });
});

describe("guardarPlan · los errores de la base salen como un código, sin su mensaje", () => {
  const SECRETO = "FICT 4.291731 fict-id-0001";
  const desconocido = (mensaje: string) => new Prisma.PrismaClientUnknownRequestError(`${mensaje} ${SECRETO}`, { clientVersion: "5.22.0" });
  const conocido = (code: string) => new Prisma.PrismaClientKnownRequestError(`falló ${SECRETO}`, { code, clientVersion: "5.22.0" });
  const resultado = async (falla: unknown): Promise<unknown> => guardarPlan(doble(falla).tx, nuevo()).then(() => null, (e: unknown) => e);

  it.each([
    ["CHECK violado (SQLSTATE 23514)", desconocido("new row for relation violates check constraint (23514)")],
    ["NOT NULL violado (SQLSTATE 23502)", desconocido("null value in column violates not-null constraint (23502)")],
    ["único violado que no es un choque (SQLSTATE 23505, sin P2002)", desconocido("duplicate key value violates unique constraint (23505)")],
  ] as const)("%s → RESTRICCION_VIOLADA, sin repetir el mensaje", async (_caso, falla) => {
    const error = await resultado(falla);
    expect(error).toBeInstanceOf(ErrorEsperados);
    expect(error).toMatchObject({ codigo: "RESTRICCION_VIOLADA", message: "RESTRICCION_VIOLADA" });
    expect(String((error as Error).message)).not.toContain("FICT");
  });

  it.each(["P1001", "P1002", "P1008", "P1017"])("un error de conexión de Prisma (%s) → BASE_NO_DISPONIBLE, sin repetir el mensaje", async (code) => {
    const error = await resultado(conocido(code));
    expect(error).toBeInstanceOf(ErrorEsperados);
    expect(error).toMatchObject({ codigo: "BASE_NO_DISPONIBLE", message: "BASE_NO_DISPONIBLE" });
  });

  it("CONTROL (verde): P2002 y P2034 siguen siendo CONFLICTO_CONCURRENTE; 22003, VALOR_FUERA_DE_RANGO", async () => {
    expect(await resultado(conocido("P2002"))).toMatchObject({ codigo: "CONFLICTO_CONCURRENTE" });
    expect(await resultado(conocido("P2034"))).toMatchObject({ codigo: "CONFLICTO_CONCURRENTE" });
    expect(await resultado(desconocido("numeric field overflow (22003)"))).toMatchObject({ codigo: "VALOR_FUERA_DE_RANGO" });
  });

  it("CONTROL (verde): un error que no es de la base ni de restricciones sube tal cual (lo traduce quien llama)", async () => {
    const otro = new Error("defecto propio");
    expect(await resultado(otro)).toBe(otro);
  });
});
