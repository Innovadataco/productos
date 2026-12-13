/**
 * Los moldes de SIMULACION (`moldes-simulacion.ts`): se derivan de la etiqueta del catálogo y de `ETIQUETA_RANGO`, nunca se
 * escriben a mano. Completitud, derivación y mutación: un molde que repite el punto, o que pone el nombre después de su lugar,
 * tiene que dar rojo.
 */
import { describe, expect, it } from "vitest";
import { ETIQUETA_RANGO } from "@/analisis/puntos/etiquetas";
import { CATALOGO } from "@/ia/catalogo";
import { ARTICULO, CLAVES_CON_MOLDE, MARCADOR_NOMBRE, MARCADOR_PUNTO, moldeATexto, moldeDeFrase, moldeDeItem, palabraDeRango } from "@/ia/prompts/moldes-simulacion";

const cuenta = (texto: string, marca: string): number => texto.split(marca).length - 1;
const etiquetaDe = (clave: (typeof CLAVES_CON_MOLDE)[number]): string => CATALOGO.SIMULACION[clave].etiqueta;
const deEspecie = (clave: (typeof CLAVES_CON_MOLDE)[number]): boolean => CATALOGO.SIMULACION[clave].politicaSujeto === "EXIGIDO";

describe("moldes de SIMULACION · completitud", () => {
  it("hay un molde por cada clave de punto del catálogo (sin el nombre ni el ancla) y un artículo por clave", () => {
    const claves = Object.keys(CATALOGO.SIMULACION).filter((c) => c !== "ESPECIE_NOMBRE" && c !== "REGLA_DEL_PLAN").sort();
    expect([...CLAVES_CON_MOLDE].sort()).toEqual(claves);
    expect(Object.keys(ARTICULO).sort()).toEqual(claves);
    for (const a of Object.values(ARTICULO)) expect(["El", "La"]).toContain(a);
  });

  it("cada clave de la tabla es la de una entrada del catálogo con rangos", () => {
    for (const clave of CLAVES_CON_MOLDE) expect(CATALOGO.SIMULACION[clave].rangos.length, clave).toBeGreaterThan(0);
  });
});

describe("moldes de SIMULACION · derivación del catálogo", () => {
  it("la frase lleva la etiqueta del catálogo tal cual, el punto UNA sola vez y el nombre UNA sola vez si es de una especie", () => {
    for (const clave of CLAVES_CON_MOLDE) {
      const rango = CATALOGO.SIMULACION[clave].rangos[0] as string;
      const frase = moldeDeFrase(clave, rango);
      expect(frase.toLowerCase(), clave).toContain(etiquetaDe(clave).replace(/ de la especie.*$/u, "").toLowerCase());
      expect(cuenta(frase, MARCADOR_PUNTO), clave).toBe(1);
      expect(cuenta(frase, MARCADOR_NOMBRE), clave).toBe(deEspecie(clave) ? 1 : 0);
      expect(frase.startsWith(ARTICULO[clave]), clave).toBe(true);
      expect(frase.endsWith(`, ${palabraDeRango(clave, rango)}.`), clave).toBe(true);
    }
  });

  it("el nombre va justo después de «de la especie», y nunca hay dos «de la especie»", () => {
    for (const clave of CLAVES_CON_MOLDE.filter(deEspecie)) {
      const frase = moldeDeFrase(clave, CATALOGO.SIMULACION[clave].rangos[0] as string);
      expect(frase, clave).toContain(`de la especie ${MARCADOR_NOMBRE}`);
      expect(cuenta(frase, "de la especie"), clave).toBe(1);
      expect(cuenta(moldeDeItem(clave), "de la especie"), clave).toBe(1);
    }
  });

  it("el ítem no lleva verbos ni punto final, y el punto va una sola vez; si el nombre queda pegado al punto se intercala «en»", () => {
    for (const clave of CLAVES_CON_MOLDE) {
      const item = moldeDeItem(clave);
      expect(item.endsWith("."), clave).toBe(false);
      expect(item, clave).not.toMatch(/\b(queda|quedan|es|son|está|están)\b/u);
      expect(cuenta(item, MARCADOR_PUNTO), clave).toBe(1);
      expect(item, clave).not.toContain(`${MARCADOR_NOMBRE} ${MARCADOR_PUNTO}`);
      expect(item, clave).not.toContain(`${MARCADOR_NOMBRE}${MARCADOR_PUNTO}`);
    }
    expect(moldeDeItem("PESO_ESPECIE")).toBe(`Peso de la especie ${MARCADOR_NOMBRE} en ${MARCADOR_PUNTO}`);
  });

  it("la clave sin «especie» en su etiqueta (nivel de la regla) la agrega al final de la etiqueta; el portafolio va sin nombre", () => {
    expect(moldeDeFrase("PUNTO_NIVEL_REGLA", "CERCA")).toBe(`La distancia al nivel de la regla de la especie ${MARCADOR_NOMBRE} queda en ${MARCADOR_PUNTO}, cerca de su nivel.`);
    expect(moldeDeFrase("PUNTO_CONCENTRACION", "ELEVADA")).toBe(`La concentración del portafolio queda en ${MARCADOR_PUNTO}, elevada.`);
    expect(moldeDeItem("PUNTO_CONCENTRACION")).toBe(`Concentración del portafolio ${MARCADOR_PUNTO}`);
  });

  it("la palabra de cada rango es la de ETIQUETA_RANGO (el nivel de la regla junta los tres de la regla) y un rango ajeno lanza", () => {
    expect(palabraDeRango("PESO_ESPECIE", "MUY_ELEVADO")).toBe(ETIQUETA_RANGO.PESO_ESPECIE.MUY_ELEVADO);
    expect(palabraDeRango("PUNTO_NIVEL_REGLA", "TOCADA")).toBe(ETIQUETA_RANGO.REGLA_TOCADA.TOCADA);
    expect(palabraDeRango("PUNTO_NIVEL_REGLA", "EN_RANGO")).toBe(ETIQUETA_RANGO.REGLA_DISTANCIA.EN_RANGO);
    expect(() => palabraDeRango("PESO_ESPECIE", "MODERADA")).toThrow(RangeError);
  });

  it("moldeATexto trae la frase y el ítem de la clave y la palabra de cada uno de sus rangos", () => {
    for (const clave of CLAVES_CON_MOLDE) {
      const texto = moldeATexto(clave);
      expect(texto, clave).toContain(moldeDeItem(clave));
      for (const rango of CATALOGO.SIMULACION[clave].rangos) {
        expect(texto, `${clave} ${rango}`).toContain(`${rango} es «${palabraDeRango(clave, rango)}»`);
      }
    }
  });
});

describe("moldes de SIMULACION · mutación (cada defecto del molde tiene que dar rojo en esta prueba)", () => {
  const defectos: readonly (readonly [string, (molde: string) => string])[] = [
    ["el punto repetido", (m) => m.replace(MARCADOR_PUNTO, `${MARCADOR_PUNTO} ${MARCADOR_PUNTO}`)],
    ["«de la especie» dos veces", (m) => m.replace(MARCADOR_NOMBRE, `${MARCADOR_NOMBRE} de la especie`)],
    ["el nombre antes de «de la especie»", (m) => m.replace(`de la especie ${MARCADOR_NOMBRE}`, `${MARCADOR_NOMBRE} de la especie`)],
  ];
  const cumple = (molde: string): boolean => cuenta(molde, MARCADOR_PUNTO) === 1 && cuenta(molde, "de la especie") === 1 && molde.includes(`de la especie ${MARCADOR_NOMBRE}`);
  it("el molde real cumple y cada defecto la rompe", () => {
    const real = moldeDeFrase("PESO_ESPECIE", "ELEVADO");
    expect(cumple(real)).toBe(true);
    for (const [nombre, mutar] of defectos) expect(cumple(mutar(real)), nombre).toBe(false);
  });
});
