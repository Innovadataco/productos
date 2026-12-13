// D-039 E3' T1 (B, VB del Líder 09-12) · cada GRANT y REVOKE de privilegios.sql pertenece a la plantilla de SU rol: los de inv_app van sueltos, antes de
// toda plantilla y fuera de cualquier IF; los de inv_precios, inv_ia, inv_alertas e inv_lectura van cada uno dentro de `IF EXISTS (… rolname = '<rol>') THEN … END IF;`
// y solo para ese rol. (code-reviewer vuelta 1, BAJO-2.) Las pruebas de mutación trabajan en memoria sobre el texto del archivo: nada se escribe.
import { describe, expect, it } from "vitest";
import { leer008 } from "./falsos";
import { ROLES_OPCIONALES, violacionesDePlantillas } from "./plantillas-privilegios";

const real = leer008("docker/migrador/privilegios.sql");
const SENTENCIA_IA = "    GRANT SELECT (id) ON TABLE public.instrumento TO inv_ia;\n";
const fin = (rol: string): number => real.indexOf("  END IF;", real.indexOf(`rolname = '${rol}') THEN`));
const inserta = (texto: string, posicion: number, fragmento: string): string => texto.slice(0, posicion) + fragmento + texto.slice(posicion);

describe("privilegios.sql: cada GRANT y REVOKE va en la plantilla de su rol", () => {
  it("el archivo real no tiene ninguna violación", () => {
    expect(violacionesDePlantillas(real)).toEqual([]);
  });

  it("hay una plantilla por cada rol opcional, y cada una con sus sentencias; inv_app tiene las suyas fuera de todo IF", () => {
    for (const rol of ROLES_OPCIONALES) expect(real.match(new RegExp(`rolname = '${rol}'`, "g")), rol).toHaveLength(1);
    expect(real).not.toMatch(/rolname = 'inv_app'/);
  });

  it("mutación: un GRANT de inv_ia pegado dentro del bloque de inv_precios se detecta", () => {
    const mutado = inserta(real, fin("inv_precios"), SENTENCIA_IA);
    expect(mutado).not.toBe(real);
    expect(violacionesDePlantillas(mutado).join("\n")).toMatch(/inv_ia/);
  });

  it("mutación: un GRANT de inv_app dentro de la plantilla de un rol opcional se detecta", () => {
    const mutado = inserta(real, fin("inv_ia"), "    GRANT SELECT (id) ON TABLE public.instrumento TO inv_app;\n");
    expect(violacionesDePlantillas(mutado).join("\n")).toMatch(/inv_app/);
  });

  it("mutación: un GRANT de un rol opcional suelto, fuera de su plantilla, se detecta", () => {
    const mutado = inserta(real, real.indexOf("  GRANT UPDATE (\"claveHash\""), "  GRANT SELECT (id) ON TABLE public.instrumento TO inv_alertas;\n");
    expect(violacionesDePlantillas(mutado).join("\n")).toMatch(/inv_alertas/);
  });

  it("mutación: una sentencia de inv_app DESPUÉS de la primera plantilla se detecta", () => {
    const mutado = inserta(real, real.indexOf("END\n$$;"), "  GRANT SELECT (id) ON TABLE public.instrumento TO inv_app;\n");
    expect(violacionesDePlantillas(mutado).join("\n")).toMatch(/inv_app/);
  });

  it("mutación: una plantilla de un rol que no es de los cuatro, o con inv_app, se detecta", () => {
    expect(violacionesDePlantillas(real.replace("rolname = 'inv_ia'", "rolname = 'inv_app'")).join("\n")).toMatch(/inv_app/);
    expect(violacionesDePlantillas(real.replace("rolname = 'inv_ia'", "rolname = 'inv_otro'")).join("\n")).toMatch(/inv_otro/);
  });

  it("mutación: una plantilla anidada o sin cerrar se detecta", () => {
    expect(violacionesDePlantillas(inserta(real, fin("inv_ia"), "    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'inv_alertas') THEN\n")).length).toBeGreaterThan(0);
    expect(violacionesDePlantillas(real.replace("  END IF;", "")).length).toBeGreaterThan(0);
  });

  it("control: el mismo texto sin tocar sigue sin violaciones (la prueba no falla por cualquier cosa)", () => {
    expect(violacionesDePlantillas(real.replace(/\n$/, "\n\n"))).toEqual([]);
  });
});
