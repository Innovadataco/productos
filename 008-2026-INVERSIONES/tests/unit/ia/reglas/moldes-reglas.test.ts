/**
 * Los moldes de REGLAS (prompt v4): un molde por clave de dato, derivado de la etiqueta del catálogo, con «de la especie [nombre]»
 * cuando el dato es de una especie y sin ellas cuando es de una regla del portafolio. El molde lleno publica con `validarSalida`.
 * Datos ficticios.
 */
import { describe, expect, it } from "vitest";
import { CATALOGO, CLAVE_ANCLA_REGLA, CLAVE_NOMBRE_ESPECIE, type ClaveReglas } from "@/ia/catalogo";
import type { EntradaPaquete, IdHecho } from "@/ia/contrato";
import { construirPaquete } from "@/ia/paquete";
import { presentar } from "@/ia/presentar";
import { CLAVES_CON_MOLDE_REGLAS, moldeReglas } from "@/ia/prompts/moldes-reglas";
import { validarSalida } from "@/ia/validador/validar";
import { ESPECIE_ALFA, HOY_FICTICIO, hecho } from "../apoyo/hechos.ficticio";
import { citasDe, salida } from "../validador/apoyo/salidas.ficticio";

const CLAVES_ESPERADAS = (Object.keys(CATALOGO.REGLAS) as ClaveReglas[]).filter((c) => c !== CLAVE_NOMBRE_ESPECIE && c !== CLAVE_ANCLA_REGLA);
const VALOR_POR_UNIDAD = { PESOS: "4613.27", FECHA: "2027-04-07", PORCENTAJE: "2.47", DIAS: "21" } as const;

/** Un paquete de REGLAS con la clave, con el nombre de una especie (H01, H02 el dato) o sin él (H01 el dato). */
function paqueteDe(clave: ClaveReglas, conEspecie: boolean) {
  const unidad = CATALOGO.REGLAS[clave].unidad as keyof typeof VALOR_POR_UNIDAD;
  const valor = VALOR_POR_UNIDAD[unidad];
  const dato = (id: IdHecho, extra = {}) => hecho(id, clave, valor, presentar(valor, unidad), extra);
  const hechos = conEspecie
    ? [hecho("H01", "ESPECIE_NOMBRE", ESPECIE_ALFA, ESPECIE_ALFA), dato("H02", { sujeto: "H01" })]
    : [dato("H01")];
  return construirPaquete({ tipo: "REGLAS", hoy: HOY_FICTICIO, versionesCalculo: { plan: "plan-ficticio-v3" }, avisos: [], hechos } as unknown as EntradaPaquete<"REGLAS">);
}

describe("moldes de REGLAS", () => {
  it("hay un molde por clave de dato: todas las de REGLAS menos el nombre y el ancla", () => {
    expect([...CLAVES_CON_MOLDE_REGLAS]).toEqual(CLAVES_ESPERADAS);
    expect(CLAVES_CON_MOLDE_REGLAS).not.toContain(CLAVE_ANCLA_REGLA);
    expect(Object.isFrozen(CLAVES_CON_MOLDE_REGLAS)).toBe(true);
  });

  it.each(CLAVES_ESPERADAS)("%s: el molde con especie lleva la etiqueta, «de la especie [nombre]» y el dato, y cierra con punto", (clave) => {
    const molde = moldeReglas(clave, true);
    expect(molde).toContain(CATALOGO.REGLAS[clave].etiqueta.split(" de la especie")[0]);
    expect(molde).toMatch(/de la especie \[nombre\]/u);
    expect(molde.match(/de la especie/gu)).toHaveLength(1);
    expect(molde).toMatch(/ (es|son) \[dato\]\.$/u);
    expect(molde).toMatch(/^(El|La|Los|Las) /u);
  });

  it.each(CLAVES_ESPERADAS.filter((c) => CATALOGO.REGLAS[c].politicaSujeto === "OPCIONAL"))("%s: una regla del portafolio va sin «de la especie [nombre]»", (clave) => {
    const molde = moldeReglas(clave, false);
    expect(molde).not.toMatch(/de la especie|\[nombre\]/u);
    expect(molde).toMatch(/ (es|son) \[dato\]\.$/u);
  });

  it.each(CLAVES_ESPERADAS.filter((c) => CATALOGO.REGLAS[c].politicaSujeto === "EXIGIDO"))("%s: un dato exigido de especie no tiene molde sin especie", (clave) => {
    expect(() => moldeReglas(clave, false)).toThrow(RangeError);
  });

  it("el nombre y el ancla no tienen molde", () => {
    expect(() => moldeReglas(CLAVE_NOMBRE_ESPECIE as never, true)).toThrow(RangeError);
    expect(() => moldeReglas(CLAVE_ANCLA_REGLA as never, false)).toThrow(RangeError);
  });

  it.each(CLAVES_ESPERADAS)("%s: el molde con especie, lleno, publica con validarSalida", (clave) => {
    const paquete = paqueteDe(clave, true);
    expect(paquete.hechos).toHaveLength(2);
    const texto = moldeReglas(clave, true).replace("[nombre]", "{H01}").replace("[dato]", "{H02}");
    const resultado = validarSalida(salida({ texto, hechos: citasDe(texto) }), paquete);
    expect(resultado.ok, resultado.ok ? "" : JSON.stringify(resultado.hallazgos)).toBe(true);
  });

  it.each(CLAVES_ESPERADAS.filter((c) => CATALOGO.REGLAS[c].politicaSujeto === "OPCIONAL"))("%s: el molde del portafolio, lleno, publica con validarSalida", (clave) => {
    const paquete = paqueteDe(clave, false);
    const texto = moldeReglas(clave, false).replace("[dato]", "{H01}");
    const resultado = validarSalida(salida({ texto, hechos: citasDe(texto) }), paquete);
    expect(resultado.ok, resultado.ok ? "" : JSON.stringify(resultado.hallazgos)).toBe(true);
  });

  it("control negativo: el id del dato en el lugar del nombre se rechaza (el error que midió la evaluación)", () => {
    const paquete = paqueteDe("REGLA_TOCADA", true);
    const texto = moldeReglas("REGLA_TOCADA", true).replace("[nombre]", "{H02}").replace("[dato]", "{H02}");
    const resultado = validarSalida(salida({ texto, hechos: citasDe(texto) }), paquete);
    expect(resultado.ok).toBe(false);
  });
});
