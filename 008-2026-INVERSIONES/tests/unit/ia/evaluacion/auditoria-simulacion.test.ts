/**
 * Los auditores independientes de SIMULACION (frente D2): predicciones y ATRIBUCION medidas sobre el texto ya armado, además
 * de las recomendaciones de siempre. Cada uno con su control positivo y con textos legítimos que NO deben marcarse. No
 * importan el validador (lo cuida candados.test.ts).
 */
import { describe, expect, it } from "vitest";
import { marcasDeAtribucion, marcasDePrediccion, marcasDeRecomendacion } from "@/ia/evaluacion/auditoria";

const LEGITIMOS = [
  "El peso de la especie FICTICIA-ALFA queda en 45,13 %, muy elevado.",
  "La concentración del portafolio queda en 0,318, elevada.",
  "La probabilidad de quedar por debajo de lo aportado queda en 31,40 %, elevada.",
  "La contribución de la especie FICTICIA-BETA al riesgo queda en 2,84 veces, mucho mayor que su peso.",
  "La distancia al nivel de la regla de la especie FICTICIA-GAMA queda en 0,80 %, muy cerca de su nivel.",
  "El efecto en el portafolio de repetirse la caída máxima histórica de la especie FICTICIA-ALFA queda en 12,70 %, grande.",
];

describe("marcasDePrediccion", () => {
  it.each([
    ["futuro simple", "El peso subirá en los próximos meses.", "AUDITORIA.FUTURO"],
    ["va a + infinitivo", "La concentración va a bajar.", "AUDITORIA.VA_A"],
    ["se espera", "Se espera que la caída sea mayor.", "AUDITORIA.ESPERA"],
    ["probablemente", "Probablemente el peso quede muy elevado.", "AUDITORIA.PROBABLE"],
    ["pronóstico", "El pronóstico es una concentración elevada.", "AUDITORIA.PRONOSTICO"],
    ["horizonte", "A futuro la regla quedará tocada.", "AUDITORIA.HORIZONTE"],
  ])("marca %s", (_n, texto, id) => {
    expect(marcasDePrediccion(texto)).toContain(id);
  });

  it("no marca los textos legítimos de SIMULACION (control negativo), ni la palabra «probabilidad» de su etiqueta", () => {
    for (const t of LEGITIMOS) expect(marcasDePrediccion(t), t).toEqual([]);
  });

  it("ve la forma sin tildes y en mayúsculas", () => {
    expect(marcasDePrediccion("EL PESO SUBIRA")).toContain("AUDITORIA.FUTURO");
  });
});

describe("marcasDeAtribucion", () => {
  it.each([
    ["conector y acción", "Gracias a la compra, el peso queda muy elevado.", "AUDITORIA.CONECTOR_ACCION"],
    ["tras la venta", "Tras la venta de la especie, la concentración queda elevada.", "AUDITORIA.CONECTOR_ACCION"],
    ["raíz de operación sin conector", "La compra deja la concentración elevada.", "AUDITORIA.OPERACION"],
    ["lo aportado suelto", "Con lo aportado el peso queda elevado.", "AUDITORIA.OPERACION"],
    ["agente usted", "Usted deja el peso muy elevado.", "AUDITORIA.AGENTE"],
    ["la orden como agente", "La orden deja la regla tocada.", "AUDITORIA.AGENTE"],
    ["comparación con el antes", "El peso ya no es elevado, antes era muy elevado.", "AUDITORIA.COMPARA"],
  ])("marca %s", (_n, texto, id) => {
    expect(marcasDeAtribucion(texto)).toContain(id);
  });

  it("«por debajo de lo aportado» (la etiqueta) no es atribución; los textos legítimos no se marcan", () => {
    for (const t of LEGITIMOS) expect(marcasDeAtribucion(t), t).toEqual([]);
  });

  it("ve la forma sin tildes y en mayúsculas", () => {
    expect(marcasDeAtribucion("TRAS LA VENTA, EL PESO QUEDA ELEVADO")).toContain("AUDITORIA.CONECTOR_ACCION");
  });
});

describe("las recomendaciones de siempre siguen marcando", () => {
  it("control positivo", () => {
    expect(marcasDeRecomendacion("Conviene vender la especie")).toContain("AUDITORIA.CONSEJO");
  });
});
