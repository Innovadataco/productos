// Los textos de /operar (frente operar-informe): «Su regla … dice …» con la acción y la cantidad tal como están en el
// plan, el estado frente al nivel (sin «Hoy» si la carga de precios se detuvo), los plazos, las fechas y el aviso fijo.
// Datos inventados (FICTICIA-*).
import { describe, expect, it } from "vitest";
import { DIAS_FECHAS, UMBRAL_CERCANA_PCT } from "@/operar/informe/armar";
import {
  AVISO_DECISION, TITULOS_GRUPO, VACIOS_GRUPO, textoTituloFechas, fraseRegla, textoEstadoRegla, textoFecha, textoPlazoRegla, textoPrecios, textoPreciosAtrasados, textoTenencia, textoVersion,
} from "@/app/operar/textos";
import type { FechaVista, ReglaOperarVista } from "@/app/operar/tipos";

const regla = (o: Partial<ReglaOperarVista>): ReglaOperarVista => ({
  id: "r", especie: "FICTICIA-A", condicion: "CIERRE_BAJO", nivel: "4613.17", accion: "VENDER", cantidad: "37", plazo: null, plazoVencido: false,
  detalle: "Detalle ficticio", estado: { tipo: "POSTURA" }, grupo: "RESTO", ...o,
});
const C = { precio: "4597.31", fecha: "2027-03-16" };
/** La regla a la que pertenece el estado: la condición y el nivel que el texto de la distancia necesita. */
const BAJO = { condicion: "CIERRE_BAJO", nivel: "4613.17" } as const;
const SOBRE = { condicion: "CIERRE_SOBRE", nivel: "4700" } as const;

describe("el aviso fijo y los precios", () => {
  it("dice que la decisión es del dueño y que 008 no recomienda", () => {
    expect(AVISO_DECISION).toBe("Información calculada por Inversiones con su plan. La decisión es suya. Inversiones no recomienda comprar ni vender.");
  });

  it("los precios: el último cierre disponible y su fecha, o que no hay; y cuándo se detuvo la carga", () => {
    expect(textoPrecios("2027-03-16")).toBe("Precios: último cierre disponible (16-mar-2027).");
    expect(textoPrecios(null)).toBe("Precios: todavía no hay cierres de las especies del portafolio.");
    expect(textoPreciosAtrasados("2027-03-16")).toBe("Atención: los precios no se han actualizado desde el 16-mar-2027.");
  });

  it("la versión del plan que rige, o que no rige ninguna", () => {
    expect(textoVersion({ numero: 7, desde: "2027-01-04" })).toBe("Plan vigente: versión 7, desde el 4-ene-2027.");
    expect(textoVersion(null)).toBe("Hoy no rige ninguna versión del plan.");
  });
});

describe("«Su regla … dice …»: acción, cantidad, condición y nivel del plan", () => {
  it.each([
    [{}, "Su regla de FICTICIA-A dice: vender 37 acciones si el cierre queda por debajo de $ 4.613,17."],
    [{ condicion: "CIERRE_SOBRE", accion: "COMPRAR", cantidad: null, nivel: "1259.17", especie: "FICTICIA-B" }, "Su regla de FICTICIA-B dice: comprar si el cierre queda por encima de $ 1.259,17."],
    [{ cantidad: "1", accion: "COMPRAR" }, "Su regla de FICTICIA-A dice: comprar 1 acción si el cierre queda por debajo de $ 4.613,17."],
    [{ condicion: "NINGUNA", accion: "NO_ACTUAR", cantidad: "4613", nivel: null }, "Su regla de FICTICIA-A dice: no actuar (4.613 acciones), sin condición."],
    [{ condicion: "NINGUNA", accion: "VENDER", cantidad: "13", nivel: null }, "Su regla de FICTICIA-A dice: vender 13 acciones, sin condición."],
    [{ condicion: "MONTO_ORDEN_BAJO", accion: "NO_ACTUAR", cantidad: null, nivel: "1237911.47", especie: null }, "Su regla de portafolio dice: no actuar si el monto por orden es menor a $ 1.237.911,47."],
    [{ condicion: "LIBRE", accion: "NO_ACTUAR", cantidad: null, nivel: null, especie: null, detalle: "Orden límite siempre (ficticia)" }, "Su regla de portafolio dice: «Orden límite siempre (ficticia)»."],
  ] as const)("%o", (o, esperado) => {
    expect(fraseRegla(regla(o))).toBe(esperado);
  });
});

describe("el estado de la regla hoy", () => {
  it("tocada: «Hoy se cumple», con el cierre y el lado; con la carga detenida, «con el último cierre disponible»", () => {
        expect(textoEstadoRegla({ tipo: "TOCADA", lado: "BAJO", cierre: C }, false)).toEqual({ principal: "Hoy se cumple: el cierre del 16-mar-2027 fue de $ 4.597,31, por debajo del nivel.", aviso: false });
    expect(textoEstadoRegla({ tipo: "TOCADA", lado: "SOBRE", cierre: C }, true)).toEqual({ principal: "Se cumple con el último cierre disponible, del 16-mar-2027: $ 4.597,31, por encima del nivel.", aviso: false });
  });

  it("en el nivel, a distancia y sin cierre al día (este con aviso); nunca «se cumple» si no está tocada", () => {
    expect(textoEstadoRegla({ tipo: "EN_EL_NIVEL", cierre: C }, false).principal).toBe("El cierre del 16-mar-2027 quedó en el nivel: $ 4.597,31.");
    expect(textoEstadoRegla({ tipo: "A_DISTANCIA", distanciaPct: "2.23", cierre: C }, false, false, SOBRE).principal).toBe(
      "El cierre del 16-mar-2027 fue de $ 4.597,31, por debajo del nivel de $ 4.700: al cierre le falta subir 2,23 % para tocarlo (la regla se cumple si cierra por encima).",
    );
    expect(textoEstadoRegla({ tipo: "SIN_CIERRE_AL_DIA", ultimo: { precio: "899.11", fecha: "2027-03-12" } }, false)).toEqual({ principal: "Sin cierre al día: el último cierre es del 12-mar-2027 ($ 899,11).", aviso: true });
    expect(textoEstadoRegla({ tipo: "SIN_CIERRE_AL_DIA", ultimo: null }, true)).toEqual({ principal: "Sin cierre al día: no hay un cierre de esta especie.", aviso: true });
    for (const e of [{ tipo: "EN_EL_NIVEL", cierre: C }, { tipo: "A_DISTANCIA", distanciaPct: "1.79", cierre: C }, { tipo: "SIN_CIERRE_AL_DIA", ultimo: C }] as const) {
      expect(textoEstadoRegla(e, false).principal.toLowerCase()).not.toContain("se cumple");
    }
  });

  it("por orden, postura y sin nivel", () => {
    expect(textoEstadoRegla({ tipo: "POR_ORDEN" }, false)).toEqual({ principal: "Inversiones no la mide con los cierres: aplica al monto de cada orden.", aviso: false });
    expect(textoEstadoRegla({ tipo: "POSTURA" }, false)).toEqual({ principal: "Es una postura del plan: no depende de un nivel de precio.", aviso: false });
    expect(textoEstadoRegla({ tipo: "SIN_NIVEL" }, false)).toEqual({ principal: "El plan no trae un nivel para medirla.", aviso: true });
    expect(textoEstadoRegla({ tipo: "SIN_ESPECIE" }, false)).toEqual({ principal: "Es de portafolio y su condición es un cierre: Inversiones no la mide sin una especie.", aviso: true });
  });

  it("con el plazo vencido, una regla tocada nunca dice «se cumple»: dice que la condición se da y que el plazo venció", () => {
    for (const atrasados of [false, true]) {
      const t = textoEstadoRegla({ tipo: "TOCADA", lado: "BAJO", cierre: C }, atrasados, true);
      expect(t).toEqual({ principal: "La condición se da con el cierre del 16-mar-2027 ($ 4.597,31, por debajo del nivel), pero su plazo venció.", aviso: true });
      expect(t.principal.toLowerCase()).not.toContain("se cumple");
    }
    expect(textoEstadoRegla({ tipo: "A_DISTANCIA", distanciaPct: "0.35", cierre: C }, false, true, BAJO).principal).toBe(
      "El cierre del 16-mar-2027 fue de $ 4.597,31, por debajo del nivel de $ 4.613,17: al cierre le falta subir 0,35 % para tocarlo (la regla se cumple si cierra por debajo).",
    );
  });

  it("los títulos y vacíos de los grupos y el de las fechas salen de las constantes del armador", () => {
    expect(TITULOS_GRUPO.cercanas).toBe(`Cerca de su nivel (a menos del ${UMBRAL_CERCANA_PCT.toString()} %)`);
    expect(VACIOS_GRUPO.cercanas).toBe(`Ninguna regla está a menos del ${UMBRAL_CERCANA_PCT.toString()} % de su nivel.`);
    expect(textoTituloFechas()).toBe(`Fechas de los próximos ${DIAS_FECHAS} días`);
  });

  it("la distancia dice de qué lado del nivel está el cierre, cuánto le falta moverse al cierre y cuándo se cumple la regla", () => {
    // Cierre ARRIBA del nivel (distancia negativa) de una regla «cierre por debajo»: al cierre le falta bajar.
    const arriba = textoEstadoRegla({ tipo: "A_DISTANCIA", distanciaPct: "-2.72", cierre: { precio: "2364.4", fecha: "2027-03-16" } }, false, false, { condicion: "CIERRE_BAJO", nivel: "2300" });
    expect(arriba).toEqual({
      principal: "El cierre del 16-mar-2027 fue de $ 2.364,4, por encima del nivel de $ 2.300: al cierre le falta bajar 2,72 % para tocarlo (la regla se cumple si cierra por debajo).",
      aviso: false,
    });
    // Cierre ABAJO del nivel (distancia positiva) de una regla «cierre por encima»: al cierre le falta subir.
    expect(textoEstadoRegla({ tipo: "A_DISTANCIA", distanciaPct: "3", cierre: C }, false, false, SOBRE).principal).toContain("al cierre le falta subir 3,00 % para tocarlo");
  });

  it("ninguna distancia sale como un porcentaje suelto con signo («+1,79 %», «−2,99 %»): siempre dice el lado y el nivel", () => {
    for (const [d, regla] of [["1.79", SOBRE], ["-2.99", BAJO], ["9.09", SOBRE], ["3", BAJO]] as const) {
      const t = textoEstadoRegla({ tipo: "A_DISTANCIA", distanciaPct: d, cierre: C }, false, false, regla).principal;
      expect(t).not.toMatch(/[+−-]\d+,\d+ %/);
      expect(t).toMatch(/por (encima|debajo) del nivel de \$ [\d.,]+: al cierre le falta (subir|bajar) \d+,\d\d % para tocarlo \(la regla se cumple si cierra por (encima|debajo)\)\./);
    }
  });

  it("el plazo: sin plazo, hasta el día o vencido", () => {
    expect(textoPlazoRegla(null, false)).toBe("Plazo: sin plazo.");
    expect(textoPlazoRegla("2027-04-02", false)).toBe("Plazo: hasta el 2-abr-2027.");
    expect(textoPlazoRegla("2027-03-01", true)).toBe("Plazo: venció el 1-mar-2027.");
  });
});

describe("las fechas de los próximos días", () => {
  const ex = (o: Partial<Extract<FechaVista, { tipo: "EX_DIVIDENDO" }>> = {}): FechaVista => ({
    tipo: "EX_DIVIDENDO", fecha: "2027-03-24", id: "x", especie: "FICTICIA-D", tipoDividendo: "ORDINARIO", cuota: 2, moneda: "COP", valorPorAccion: "37.91", fechaPago: "2027-03-31", tenencia: "0", ...o,
  });

  it("un ex-dividendo: especie, tipo, cuota, valor por acción, pago y las acciones de hoy", () => {
    expect(textoFecha(ex())).toEqual({ cuando: "24-mar-2027", que: "Ex-dividendo de FICTICIA-D", detalle: "ordinario, cuota 2: $ 37,91 por acción; pago el 31-mar-2027; sin acciones hoy." });
    expect(textoFecha(ex({ tipoDividendo: "EXTRAORDINARIO", especie: null, tenencia: "37" })).detalle).toContain("extraordinario, cuota 2");
    expect(textoFecha(ex({ especie: null })).que).toBe("Ex-dividendo de una especie sin nemotécnico");
  });

  it("DIV-USD · un ex-dividendo en USD dice «US$ 0,20 por acción (en USD, no se convierte)», nunca con el signo de pesos", () => {
    const d = textoFecha(ex({ moneda: "USD", valorPorAccion: "0.2" })).detalle;
    expect(d).toBe("ordinario, cuota 2: US$ 0,20 por acción (en USD, no se convierte); pago el 31-mar-2027; sin acciones hoy.");
    expect(d).not.toMatch(/(?<!US)\$ \d/);
  });

  it("un plazo: el último día de su regla, con la acción y la condición del plan", () => {
    const plazo: FechaVista = { tipo: "PLAZO", fecha: "2027-04-02", id: "r-b", especie: "FICTICIA-B", accion: "VENDER", cantidad: "13", condicion: "CIERRE_SOBRE", nivel: "1259.17" };
    expect(textoFecha(plazo)).toEqual({ cuando: "2-abr-2027", que: "Último día del plazo de su regla de FICTICIA-B, que dice", detalle: "vender 13 acciones si el cierre queda por encima de $ 1.259,17." });
    expect(textoFecha({ ...plazo, especie: null, condicion: "LIBRE", accion: "NO_ACTUAR", cantidad: null, nivel: null }).que).toBe("Último día del plazo de su regla de portafolio, que dice");
  });

  it("las acciones de hoy: con, sin o por verificar", () => {
    expect(textoTenencia("37")).toBe("con 37 acciones hoy");
    expect(textoTenencia("1")).toBe("con 1 acción hoy");
    expect(textoTenencia("0")).toBe("sin acciones hoy");
    expect(textoTenencia("-13")).toBe("acciones de hoy por verificar: faltan compras cargadas");
  });
});
