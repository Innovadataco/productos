// ¿El error es la base rechazando un DATO (y no una falla de permisos, de conexión o de esquema)? Por el prefijo propio de los mensajes de los
// disparadores («dividendo_yahoo: ») o por el SQLSTATE de una restricción (23514 CHECK, 23001 restrict). Nombrar la tabla no basta: una falta de GRANT
// también la nombra y NO es un dato rechazado.
import { describe, expect, it } from "vitest";
import { causaDelRechazo, esRechazoDeDato } from "@/dividendos/captura/rechazo";

const conMeta = (mensaje: string, meta: unknown, code = "P2010") => Object.assign(new Error(mensaje), { code, meta });

describe("esRechazoDeDato", () => {
  it.each([
    ["el prefijo del disparador", new Error("dividendo_yahoo: no hay dividendos del futuro")],
    ["el prefijo dentro del mensaje de Prisma", new Error("Raw query failed. Message: `dividendo_yahoo: el dividendo tiene más de 6 años`")],
    ["el SQLSTATE de una CHECK en meta", conMeta("fallo", { code: "23514" })],
    ["el SQLSTATE de restrict en meta", conMeta("fallo", { code: "23001" })],
    ["el código de Prisma de una restricción (P2004)", Object.assign(new Error("fallo"), { code: "P2004" })],
  ])("sí: %s", (_n, error) => {
    expect(esRechazoDeDato(error)).toBe(true);
  });

  it.each([
    ["una falta de GRANT que nombra la tabla", conMeta("permission denied for table dividendo_yahoo", { code: "42501" })],
    ["la tabla que no existe", new Error('relation "dividendo_yahoo" does not exist')],
    ["la conexión caída", Object.assign(new Error("Can't reach database server"), { code: "P1001" })],
    ["un error cualquiera", new RangeError("cálculo roto")],
    ["algo que no es un Error", "dividendo_yahoo: texto suelto"],
    ["un SQLSTATE suelto en el mensaje (solo cuenta el de meta.code)", new Error("Code: `23514`. Message: `new row violates check constraint`")],
    ["null", null],
    ["un 25P02 (transacción abortada): no es un dato rechazado, se propaga", new Error('PostgresError { code: "25P02", message: "current transaction is aborted, commands ignored until end of transaction block" }')],
  ])("no: %s", (_n, error) => {
    expect(esRechazoDeDato(error)).toBe(false);
  });
});

// La causa se lee del TEXTO exacto del disparador: el error real llega como PrismaClientUnknownRequestError sin `code` ni `meta`.
describe("causaDelRechazo", () => {
  const prisma = (mensaje: string) => new Error(`Invalid \`prisma.dividendoYahoo.createMany()\` invocation: PostgresError { code: "23514", message: "${mensaje}", severity: "ERROR" }`);

  it.each([
    ["el tope de 5 valores por evento", prisma("dividendo_yahoo: demasiados valores para el mismo evento (tope 5)"), "TOPE_VALORES_EVENTO"],
    ["el tope de 2.000 filas de la especie", prisma("dividendo_yahoo: demasiadas filas para la especie (tope 2000)"), "TOPE_FILAS_ESPECIE"],
    ["otro mensaje de disparador", prisma("dividendo_yahoo: no hay dividendos del futuro"), "SIN_CLASIFICAR"],
    ["una CHECK por SQLSTATE sin mensaje de disparador", conMeta("fallo", { code: "23514" }), "SIN_CLASIFICAR"],
    ["un 25P02", new Error('PostgresError { code: "25P02", message: "current transaction is aborted, commands ignored until end of transaction block" }'), "SIN_CLASIFICAR"],
    ["algo que no es un Error aunque diga el texto", "dividendo_yahoo: demasiadas filas para la especie (tope 2000)", "SIN_CLASIFICAR"],
    ["null", null, "SIN_CLASIFICAR"],
  ])("%s → %s", (_n, error, causa) => {
    expect(causaDelRechazo(error)).toBe(causa);
  });
});
