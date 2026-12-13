// El apoyo tests/integracion/apoyo/precondicion-public.ts (D-038 R1b): la línea literal que revoca el USAGE de PUBLIC se lee de crear-roles-prod.sql
// POR SU CONTENIDO (no por número de línea) y debe aparecer exactamente una vez; si no, falla.
import { describe, expect, it } from "vitest";
import { lineaDelArchivo, lineaRevokePublic } from "../../integracion/apoyo/precondicion-public";
import { leer008 } from "./falsos";

const LINEA = "REVOKE ALL ON SCHEMA public FROM PUBLIC;";

describe("lineaRevokePublic", () => {
  it("devuelve la línea literal del archivo real", () => {
    expect(lineaDelArchivo()).toBe(LINEA);
    expect(lineaRevokePublic(leer008("scripts/crear-roles-prod.sql"))).toBe(LINEA);
  });

  it("no depende del número de línea: la encuentra con otras líneas antes, con sangría y con espacios al final", () => {
    expect(lineaRevokePublic(`SELECT 1;\n\n-- x\n  ${LINEA}  \nSELECT 2;\n`)).toBe(LINEA);
  });

  it("falla si no aparece (ni siquiera comentada)", () => {
    expect(() => lineaRevokePublic("SELECT 1;\n")).toThrow(/exactamente una vez.*0/);
    expect(() => lineaRevokePublic(`-- ${LINEA}\n`)).toThrow(/exactamente una vez.*0/);
  });

  it("falla si aparece dos veces", () => {
    expect(() => lineaRevokePublic(`${LINEA}\n${LINEA}\n`)).toThrow(/exactamente una vez.*2/);
  });

  it("no acepta variantes (otro esquema u otro destinatario)", () => {
    expect(() => lineaRevokePublic("REVOKE ALL ON SCHEMA public FROM inv_app;\n")).toThrow();
    expect(() => lineaRevokePublic("REVOKE USAGE ON SCHEMA public FROM PUBLIC;\n")).toThrow();
  });
});
