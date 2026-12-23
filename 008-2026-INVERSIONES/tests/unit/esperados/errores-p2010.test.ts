// INV-SPEC-18 · F3c (ROJO) · B-1 (code-review delta F3c): los errores de sentencias CRUDAS ($executeRaw: `SET LOCAL lock_timeout`, `pg_advisory_xact_lock`, `SET CONSTRAINTS`) no llegan
// como PrismaClientUnknownRequestError sino como PrismaClientKnownRequestError con code P2010 y el SQLSTATE en `meta.code` (forma real capturada con Prisma 5.22.0 contra una base de
// pruebas: name PrismaClientKnownRequestError, code P2010, meta { code: "55P03", message: "ERROR: canceling statement due to lock timeout" }, message «Raw query failed. Code: `55P03`. Message: …»).
// Hoy salen como ERROR_INTERNO (diagnóstico mudo). Contrato: P2010 con SQLSTATE 55P03 (lock_timeout del candado consultivo) → BASE_OCUPADA; con 23514, 23502 o 23505 → RESTRICCION_VIOLADA
// (un 23505 de los índices vigentes sigue siendo CONFLICTO_CONCURRENTE, por P2002 o P2034, y se decide antes); cualquier otro SQLSTATE o un P2010 sin meta → ERROR_INTERNO. Un 55P03 que llega
// SIN P2010 (por mensaje) también es BASE_OCUPADA. Ni el mensaje ni `meta.message` (con la fila y los valores) salen: ni en el ErrorEsperados ni en la huella. Datos ficticios.
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { ErrorEsperados, comoErrorEsperados, errorDeBase, huellaDeFallo } from "@/esperados/errores";
import { guardarPlan } from "@/esperados/guardar";
import { huellaDeRecalculo } from "@/esperados/huella";
import { planificar, type ConteosPlan } from "@/esperados/planificar";
import { esperado } from "./apoyo";

const SECRETO = "FICT 4.291731 fict-id-0001";
const VERSION = "5.22.0";
const NO_DEBE_SALIR = ["FICT", "fict-id-0001", "4.291731", "Raw query failed", "Failing row", "canceling statement", "lock timeout", "violates"] as const;
const SIN_CONTEOS: ConteosPlan = { nuevos: 0, versiones: 0, anulados: 0, sinCambios: 0, provisionales: 0, revisar: 0, intactos: 0 };

/** La forma real de un error de sentencia cruda en Prisma 5.22: P2010, el SQLSTATE y el mensaje de la base en `meta`, y el mensaje largo con el mismo texto. */
function crudo(sqlstate: string, detalle: string, metodo = "$executeRaw"): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError(
    `\nInvalid \`prisma.${metodo}()\` invocation:\n\n\nRaw query failed. Code: \`${sqlstate}\`. Message: \`${detalle} ${SECRETO}\``,
    { code: "P2010", clientVersion: VERSION, meta: { code: sqlstate, message: `${detalle} ${SECRETO}` } },
  );
}
const TIEMPO_DEL_CANDADO = () => crudo("55P03", "ERROR: canceling statement due to lock timeout");

const sinDatos = (texto: string): void => {
  for (const dato of NO_DEBE_SALIR) expect(texto, dato).not.toContain(dato);
};

describe("comoErrorEsperados: un error de sentencia cruda (P2010) se diagnostica por su SQLSTATE", () => {
  it("P2010 con SQLSTATE 55P03 (lock_timeout del candado) → BASE_OCUPADA, sin mensaje ni valores", () => {
    const e = comoErrorEsperados(TIEMPO_DEL_CANDADO());
    expect([e.codigo, e.message]).toEqual(["BASE_OCUPADA", "BASE_OCUPADA"]);
    sinDatos(`${e.codigo} ${e.message} ${e.name} ${String(e.cause ?? "")}`);
  });

  it.each([
    ["23514 (CHECK)", "23514", "ERROR: new row for relation \"movimiento_esperado\" violates check constraint \"fict_check\"\nDETAIL: Failing row contains"],
    ["23502 (NOT NULL)", "23502", "Failing row contains"],
    ["23505 (único)", "23505", "Key (clave)=(fict) already exists."],
  ] as const)("P2010 con SQLSTATE %s → RESTRICCION_VIOLADA, sin mensaje ni valores", (_caso, sqlstate, detalle) => {
    const e = comoErrorEsperados(crudo(sqlstate, detalle));
    expect([e.codigo, e.message]).toEqual(["RESTRICCION_VIOLADA", "RESTRICCION_VIOLADA"]);
    sinDatos(`${e.codigo} ${e.message} ${e.name} ${String(e.cause ?? "")}`);
  });

  it("errorDeBase devuelve el ErrorEsperados del código; nunca el error original ni su mensaje", () => {
    const base = errorDeBase(TIEMPO_DEL_CANDADO());
    expect(base).toBeInstanceOf(ErrorEsperados);
    expect(base?.codigo).toBe("BASE_OCUPADA");
    expect(errorDeBase(crudo("23514", "ERROR: check"))?.codigo).toBe("RESTRICCION_VIOLADA");
  });

  it("un 55P03 que llega SIN P2010 (error sin código, por su mensaje) también es BASE_OCUPADA", () => {
    const e = comoErrorEsperados(new Prisma.PrismaClientUnknownRequestError(`ERROR: canceling statement due to lock timeout (55P03) ${SECRETO}`, { clientVersion: VERSION }));
    expect([e.codigo, e.message]).toEqual(["BASE_OCUPADA", "BASE_OCUPADA"]);
  });

  it.each([
    ["42704 (constraint inexistente en SET CONSTRAINTS)", "42704"],
    ["40P01 (deadlock)", "40P01"],
    ["57014 (query_canceled, no es el candado)", "57014"],
  ] as const)("P2010 con otro SQLSTATE %s → ERROR_INTERNO", (_caso, sqlstate) => {
    const e = comoErrorEsperados(crudo(sqlstate, "ERROR: otra cosa"));
    expect([e.codigo, e.message]).toEqual(["ERROR_INTERNO", "ERROR_INTERNO"]);
  });

  it("P2010 sin meta, o con un meta sin código o con un código que no es un SQLSTATE de cinco caracteres → ERROR_INTERNO", () => {
    const sinMeta = new Prisma.PrismaClientKnownRequestError(`Raw query failed ${SECRETO}`, { code: "P2010", clientVersion: VERSION });
    const metaVacio = new Prisma.PrismaClientKnownRequestError(`Raw query failed ${SECRETO}`, { code: "P2010", clientVersion: VERSION, meta: {} });
    const metaRaro = new Prisma.PrismaClientKnownRequestError(`Raw query failed ${SECRETO}`, { code: "P2010", clientVersion: VERSION, meta: { code: 55003, message: SECRETO } });
    const metaLargo = new Prisma.PrismaClientKnownRequestError(`Raw query failed ${SECRETO}`, { code: "P2010", clientVersion: VERSION, meta: { code: "55P03 y más", message: SECRETO } });
    for (const error of [sinMeta, metaVacio, metaRaro, metaLargo]) expect(comoErrorEsperados(error).codigo).toBe("ERROR_INTERNO");
  });

  it("CONTROL (verde): el SQLSTATE manda por `meta.code`, no por un número suelto en el mensaje (un dato con 23514 o 55P03 no cambia el código)", () => {
    const e = new Prisma.PrismaClientKnownRequestError("Raw query failed. Code: `42704`. Message: `fila 23514 y 55P03`", { code: "P2010", clientVersion: VERSION, meta: { code: "42704", message: "fila 23514 y 55P03" } });
    expect(comoErrorEsperados(e).codigo).toBe("ERROR_INTERNO");
  });

  it("CONTROL (verde): un P2010 nunca se convierte en BASE_NO_DISPONIBLE ni en CONFLICTO_CONCURRENTE", () => {
    for (const sqlstate of ["55P03", "23514", "23502", "23505", "42704"]) {
      expect(["BASE_NO_DISPONIBLE", "CONFLICTO_CONCURRENTE"], sqlstate).not.toContain(comoErrorEsperados(crudo(sqlstate, "ERROR")).codigo);
    }
  });
});

describe("la huella con un error de sentencia cruda: solo el código", () => {
  it("huellaDeRecalculo acepta BASE_OCUPADA (patrón ^[A-Z][A-Z0-9_]*$)", () => {
    expect(huellaDeRecalculo("cli", SIN_CONTEOS, "BASE_OCUPADA")).toBe("[esperados] origen=cli nuevos=0 versiones=0 anulados=0 sin_cambios=0 provisionales=0 revisar=0 codigo=BASE_OCUPADA");
  });

  it("huellaDeFallo de un P2010 55P03 termina en codigo=BASE_OCUPADA, sin el mensaje, la fila ni los valores", () => {
    const huella = huellaDeFallo("cli", comoErrorEsperados(TIEMPO_DEL_CANDADO()));
    expect(huella).toBe("[esperados] origen=cli nuevos=0 versiones=0 anulados=0 sin_cambios=0 provisionales=0 revisar=0 codigo=BASE_OCUPADA");
    sinDatos(huella);
  });

  it("huellaDeFallo de un P2010 23514 termina en codigo=RESTRICCION_VIOLADA, sin el mensaje, la fila ni los valores", () => {
    const huella = huellaDeFallo("decreto", comoErrorEsperados(crudo("23514", "ERROR: new row violates check constraint")));
    expect(huella).toMatch(/ codigo=RESTRICCION_VIOLADA$/);
    sinDatos(huella);
  });
});

/** Un cliente sin `$transaction` (guardarPlan escribe en él tal cual): la sentencia cruda que cumple `falla` lanza el error dado. */
function dobleQueFalla(falla: RegExp, error: unknown) {
  const tx = {
    $executeRaw: async (partes: TemplateStringsArray) => {
      if (falla.test(partes.join("?"))) throw error;
      return 0;
    },
    movimientoEsperado: {
      groupBy: async () => [],
      updateMany: async () => ({ count: 1 }),
      create: async () => ({ id: "fict-id" }),
    },
  };
  return tx as never;
}
const capturar = async (promesa: Promise<unknown>): Promise<unknown> => promesa.then(() => undefined, (e: unknown) => e);

describe("guardarPlan: una sentencia cruda que falla sube con su código", () => {
  const plan = () => planificar([esperado()], []);

  it("el lock_timeout del candado consultivo (P2010 55P03 en pg_advisory_xact_lock) → ErrorEsperados BASE_OCUPADA, sin el mensaje", async () => {
    const error = await capturar(guardarPlan(dobleQueFalla(/pg_advisory_xact_lock/, TIEMPO_DEL_CANDADO()), plan()));
    expect(error).toBeInstanceOf(ErrorEsperados);
    expect((error as ErrorEsperados).codigo).toBe("BASE_OCUPADA");
    sinDatos(`${(error as Error).message} ${(error as Error).name}`);
  });

  it("el rechazo del disparador diferido (P2010 23514 en SET CONSTRAINTS) → ErrorEsperados RESTRICCION_VIOLADA, sin el mensaje", async () => {
    const error = await capturar(guardarPlan(dobleQueFalla(/SET CONSTRAINTS/, crudo("23514", "ERROR: un retiro sin su sucesora")), plan()));
    expect(error).toBeInstanceOf(ErrorEsperados);
    expect((error as ErrorEsperados).codigo).toBe("RESTRICCION_VIOLADA");
    sinDatos(`${(error as Error).message} ${(error as Error).name}`);
  });

  it("un P2010 con otro SQLSTATE en el SET LOCAL sube tal cual (el que llama lo vuelve ERROR_INTERNO sin su mensaje)", async () => {
    const original = crudo("42704", "ERROR: otra cosa");
    const error = await capturar(guardarPlan(dobleQueFalla(/SET LOCAL lock_timeout/, original), plan()));
    expect(error).toBe(original);
    expect(comoErrorEsperados(error).codigo).toBe("ERROR_INTERNO");
  });

  it("CONTROL (verde): P2002 y P2034 siguen siendo CONFLICTO_CONCURRENTE (se deciden antes que el SQLSTATE)", async () => {
    for (const code of ["P2002", "P2034"]) {
      const choque = new Prisma.PrismaClientKnownRequestError(`choque ${SECRETO}`, { code, clientVersion: VERSION });
      const error = await capturar(guardarPlan(dobleQueFalla(/pg_advisory_xact_lock/, choque), plan()));
      expect((error as ErrorEsperados).codigo, code).toBe("CONFLICTO_CONCURRENTE");
    }
  });
});
