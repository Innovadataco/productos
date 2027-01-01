/** Reconocer el error propio de la base en las dos formas en que Prisma 5.22 lo muestra. */
import { describe, expect, test } from "vitest";
import { esSesionSinUso } from "@/db/sesion-sin-uso";

const cruda = (code: string) => Object.assign(new Error(`Raw query failed. Code: \`${code}\`.`), { code: "P2010", meta: { code } });
const deModelo = (code: string) =>
  new Error(`ConnectorError(ConnectorError { kind: QueryError(PostgresError { code: "${code}", message: "x" }) })`);

describe("esSesionSinUso", () => {
  test.each([
    ["cruda", cruda("VS001")],
    ["de modelo", deModelo("VS001")],
  ])("reconoce la consulta %s", (_clase, error) => {
    expect(esSesionSinUso(error)).toBe(true);
  });

  test.each([
    ["otra cruda", cruda("42501")],
    ["otra de modelo", deModelo("P0001")],
    ["un mensaje que solo nombra el código", new Error("VS001")],
    ["P2010 sin meta", Object.assign(new Error("x"), { code: "P2010" })],
    ["el código fuera de P2010", Object.assign(new Error("x"), { code: "P2002", meta: { code: "VS001" } })],
    ["un texto", 'PostgresError { code: "VS001"'],
    ["nulo", null],
    ["indefinido", undefined],
  ])("no confunde %s", (_caso, error) => {
    expect(esSesionSinUso(error)).toBe(false);
  });
});
