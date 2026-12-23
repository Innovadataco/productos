// INV-SPEC-18 · F3c (ROJO) · M4 (code-review F3): códigos de error con los que se puede diagnosticar un fallo, SIN valores. Hasta F3b todo caía en ERROR_INTERNO y el
// hallazgo A1 (el recálculo no cargaba por «server-only») tardó en verse. Un error de conexión de Prisma (P1001, P1002, P1008, P1017, o una PrismaClientInitializationError)
// es BASE_NO_DISPONIBLE; una violación de CHECK / NOT NULL / único que no es un choque (SQLSTATE 23514, 23502, 23505) es RESTRICCION_VIOLADA. El mensaje, que puede
// traer nemotécnicos, ids o valores, nunca sale: ni en el error ni en la huella. La huella acepta los tres códigos nuevos (MODULO_NO_CARGA incluido). Datos ficticios.
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { ErrorEsperados, codigoDeError, comoErrorEsperados, huellaDeFallo } from "@/esperados/errores";
import { huellaDeRecalculo } from "@/esperados/huella";
import type { ConteosPlan } from "@/esperados/planificar";

const SECRETO = "FICT 4.291731 fict-id-0001";
const VERSION = "5.22.0";
const conocido = (code: string) => new Prisma.PrismaClientKnownRequestError(`falló ${SECRETO}`, { code, clientVersion: VERSION });
const desconocido = (mensaje: string) => new Prisma.PrismaClientUnknownRequestError(`${mensaje} ${SECRETO}`, { clientVersion: VERSION });
const SIN_CONTEOS: ConteosPlan = { nuevos: 0, versiones: 0, anulados: 0, sinCambios: 0, provisionales: 0, revisar: 0, intactos: 0 };

describe("comoErrorEsperados: el código que sale de un error de la base", () => {
  it.each(["P1001", "P1002", "P1008", "P1017"])("un PrismaClientKnownRequestError %s → BASE_NO_DISPONIBLE (sin su mensaje)", (code) => {
    const e = comoErrorEsperados(conocido(code));
    expect([e.codigo, e.message]).toEqual(["BASE_NO_DISPONIBLE", "BASE_NO_DISPONIBLE"]);
  });

  it("un PrismaClientInitializationError con su errorCode P1001 → BASE_NO_DISPONIBLE", () => {
    const e = comoErrorEsperados(new Prisma.PrismaClientInitializationError(`Can't reach database server at ${SECRETO}`, VERSION, "P1001"));
    expect(e.codigo).toBe("BASE_NO_DISPONIBLE");
  });

  it("un PrismaClientInitializationError SIN errorCode (así llega a veces una base inalcanzable) → BASE_NO_DISPONIBLE", () => {
    const e = comoErrorEsperados(new Prisma.PrismaClientInitializationError(`Can't reach database server at ${SECRETO}`, VERSION));
    expect([e.codigo, e.message]).toEqual(["BASE_NO_DISPONIBLE", "BASE_NO_DISPONIBLE"]);
  });

  it.each([
    ["23514 (CHECK)", "violates check constraint (23514)"],
    ["23502 (NOT NULL)", "violates not-null constraint (23502)"],
    ["23505 (único, sin P2002)", "violates unique constraint (23505)"],
  ] as const)("un PrismaClientUnknownRequestError con SQLSTATE %s → RESTRICCION_VIOLADA (sin su mensaje)", (_caso, mensaje) => {
    const e = comoErrorEsperados(desconocido(mensaje));
    expect([e.codigo, e.message]).toEqual(["RESTRICCION_VIOLADA", "RESTRICCION_VIOLADA"]);
  });

  it("CONTROL (verde): un ErrorEsperados se conserva; un código de Prisma sin relación y un Error cualquiera siguen siendo ERROR_INTERNO", () => {
    const propio = new ErrorEsperados("CONFLICTO_CONCURRENTE");
    expect(comoErrorEsperados(propio)).toBe(propio);
    expect(comoErrorEsperados(conocido("P2025")).codigo).toBe("ERROR_INTERNO");
    expect(comoErrorEsperados(new Error(`falló con ${SECRETO}`)).codigo).toBe("ERROR_INTERNO");
  });
});

describe("la huella: acepta los códigos nuevos y nunca imprime el mensaje, ids ni valores", () => {
  it.each(["MODULO_NO_CARGA", "BASE_NO_DISPONIBLE", "RESTRICCION_VIOLADA"])("huellaDeRecalculo acepta %s (patrón ^[A-Z][A-Z0-9_]*$) y lleva solo conteos y el código", (codigo) => {
    const huella = huellaDeRecalculo("decreto", SIN_CONTEOS, codigo);
    expect(huella).toBe(`[esperados] origen=decreto nuevos=0 versiones=0 anulados=0 sin_cambios=0 provisionales=0 revisar=0 codigo=${codigo}`);
  });

  it("huellaDeFallo con un error de conexión de Prisma termina en codigo=BASE_NO_DISPONIBLE, sin el mensaje (ni FICT, ni el id, ni el valor)", () => {
    const huella = huellaDeFallo("cli", comoErrorEsperados(conocido("P1001")));
    expect(huella).toMatch(/ codigo=BASE_NO_DISPONIBLE$/);
    for (const dato of ["FICT", "fict-id-0001", "4.291731", "falló"]) expect(huella, dato).not.toContain(dato);
  });

  it("huellaDeFallo con una restricción violada termina en codigo=RESTRICCION_VIOLADA, sin el mensaje", () => {
    const huella = huellaDeFallo("diario", comoErrorEsperados(desconocido("violates check constraint (23514)"))) ;
    expect(huella).toMatch(/ codigo=RESTRICCION_VIOLADA$/);
    for (const dato of ["FICT", "fict-id-0001", "4.291731", "violates"]) expect(huella, dato).not.toContain(dato);
  });

  it("codigoDeError de un ErrorEsperados(MODULO_NO_CARGA) es ese código (el patrón lo admite); uno mal formado sigue siendo ERROR_INTERNO", () => {
    expect(codigoDeError(new ErrorEsperados("MODULO_NO_CARGA"))).toBe("MODULO_NO_CARGA");
    expect(codigoDeError(new ErrorEsperados("modulo no carga FICT"))).toBe("ERROR_INTERNO");
  });
});
