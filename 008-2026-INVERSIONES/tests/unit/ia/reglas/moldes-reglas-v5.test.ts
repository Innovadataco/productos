/**
 * Los moldes de REGLAS del prompt v5: un molde por clave de dato, derivado de la etiqueta del catálogo, SIN el nombre de la especie ni
 * «de la especie» (los escribe el código) y sin molde aparte para el portafolio: todos tienen la forma «La/El <etiqueta> es/son [dato].».
 * El molde lleno publica con `validarSalida`, y el texto publicado lleva el sujeto del dato puesto por el código. Datos ficticios.
 */
import { describe, expect, it } from "vitest";
import { CATALOGO, CLAVE_ANCLA_REGLA, esClaveDeRegla, type ClaveReglas } from "@/ia/catalogo";
import type { EntradaPaquete, IdHecho } from "@/ia/contrato";
import { construirPaquete } from "@/ia/paquete";
import { presentar } from "@/ia/presentar";
import { CLAVES_CON_MOLDE_REGLAS } from "@/ia/prompts/moldes-reglas";
import { moldeReglasV5, textoDeMoldesReglasV5 } from "@/ia/prompts/moldes-reglas-v5";
import { validarSalida } from "@/ia/validador/validar";
import { ESPECIE_ALFA, HOY_FICTICIO, hecho } from "../apoyo/hechos.ficticio";
import { citasDe, salida } from "../validador/apoyo/salidas.ficticio";

const VALOR_POR_UNIDAD = { PESOS: "4613.27", FECHA: "2027-04-07", PORCENTAJE: "2.47", DIAS: "21" } as const;
const vigente = { fecha: HOY_FICTICIO, frescura: "HOY" } as const;

/** Un paquete con el dato de la clave: de una especie (nombre H01, [ancla H02,] dato) o, con `deEspecie` falso, de una regla de portafolio (ancla H01, dato H02). */
function paqueteDe(clave: ClaveReglas, deEspecie: boolean) {
  const unidad = CATALOGO.REGLAS[clave].unidad as keyof typeof VALOR_POR_UNIDAD;
  const valor = VALOR_POR_UNIDAD[unidad];
  const ancla = (id: IdHecho, extra = {}) => hecho(id, CLAVE_ANCLA_REGLA, "2027-02-03", presentar("2027-02-03", "FECHA"), { ...vigente, ...extra });
  const dato = (id: IdHecho, sujeto: IdHecho) => hecho(id, clave, valor, presentar(valor, unidad), { ...vigente, sujeto });
  const hechos = !deEspecie
    ? [ancla("H01"), dato("H02", "H01")]
    : esClaveDeRegla(clave)
      ? [hecho("H01", "ESPECIE_NOMBRE", ESPECIE_ALFA, ESPECIE_ALFA), ancla("H02", { sujeto: "H01" }), dato("H03", "H02")]
      : [hecho("H01", "ESPECIE_NOMBRE", ESPECIE_ALFA, ESPECIE_ALFA), dato("H02", "H01")];
  return construirPaquete({ tipo: "REGLAS", hoy: HOY_FICTICIO, versionesCalculo: { plan: "plan-ficticio-v3" }, avisos: [], hechos } as unknown as EntradaPaquete<"REGLAS">);
}

const CON_PORTAFOLIO = CLAVES_CON_MOLDE_REGLAS.filter((c) => CATALOGO.REGLAS[c].politicaSujeto === "OPCIONAL");

describe("moldes de REGLAS v5", () => {
  it("hay un molde por clave de dato, las mismas que en v4, y el texto junta los de todas", () => {
    expect(CLAVES_CON_MOLDE_REGLAS).toHaveLength(14);
    const texto = textoDeMoldesReglasV5();
    for (const clave of CLAVES_CON_MOLDE_REGLAS) expect(texto, clave).toContain(moldeReglasV5(clave));
  });

  it.each(CLAVES_CON_MOLDE_REGLAS)("%s: la etiqueta, «es» o «son» y el dato; sin nombre ni «de la especie»; cierra con punto", (clave) => {
    const molde = moldeReglasV5(clave);
    expect(molde).not.toMatch(/\[nombre\]|de la especie/u);
    expect(molde).toMatch(/^(El|La|Los|Las) /u);
    expect(molde).toMatch(/ (es|son) \[dato\]\.$/u);
    expect(molde.replace(/^(El|La|Los|Las) /u, "").replace(/ (es|son) \[dato\]\.$/u, "")).toContain(CATALOGO.REGLAS[clave].etiqueta.replace(/ de la especie$/u, "").split(" ")[0]);
  });

  it("las etiquetas que traían «de la especie» (el cierre) la pierden: el sujeto lo pone el código", () => {
    expect(moldeReglasV5("CIERRE_ESPECIE")).toBe("El precio de cierre es [dato].");
    expect(moldeReglasV5("FECHA_CIERRE_ESPECIE")).toBe("La fecha del cierre es [dato].");
  });

  it("el molde del plazo ya no se distingue del de los demás datos: un solo molde por clave, de la especie o del portafolio", () => {
    expect(moldeReglasV5("REGLA_PLAZO")).toBe("El plazo de la regla es [dato].");
    expect(() => moldeReglasV5("ESPECIE_NOMBRE" as never)).toThrow(RangeError);
    expect(() => moldeReglasV5(CLAVE_ANCLA_REGLA as never)).toThrow(RangeError);
  });

  it.each(CLAVES_CON_MOLDE_REGLAS)("%s: el molde lleno publica, con «De la especie» antepuesto por el código", (clave) => {
    const p = paqueteDe(clave, true);
    const id = p.hechos.at(-1)?.id as string;
    const texto = moldeReglasV5(clave).replace("[dato]", `{${id}}`);
    const r = validarSalida(salida({ texto, hechos: citasDe(texto) }), p);
    expect(r.ok, r.ok ? "" : JSON.stringify(r.hallazgos.map((h) => h.patron))).toBe(true);
    if (!r.ok) return;
    const dicho = r.resumen.frases.at(-1)?.texto as string;
    expect(dicho).toMatch(new RegExp(`^De la especie ${ESPECIE_ALFA}, (el|la|los) `, "u"));
    expect(dicho.match(/especie/gu)?.length).toBe(1);
    expect(r.resumen.citados).toContain("H01");
  });

  it.each(CON_PORTAFOLIO)("%s: de una regla de portafolio, el mismo molde publica con «Del portafolio,»", (clave) => {
    const p = paqueteDe(clave, false);
    const texto = moldeReglasV5(clave).replace("[dato]", "{H02}");
    const r = validarSalida(salida({ texto, hechos: citasDe(texto) }), p);
    expect(r.ok, r.ok ? "" : JSON.stringify(r.hallazgos.map((h) => h.patron))).toBe(true);
    if (r.ok) expect(r.resumen.frases.at(-1)?.texto).toMatch(/^Del portafolio, (el|la|los) /u);
  });
});
