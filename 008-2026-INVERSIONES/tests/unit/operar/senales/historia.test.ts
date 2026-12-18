// Señal 5 · precio frente a su historia (D-039 §1; E3b A1). Rojo primero. Datos FICTICIOS (`.ficticio.`).
import { describe, expect, it, vi } from "vitest";
import { validarSenal } from "@/operar/senales/construir";
import { senalHistoria, type EntradaHistoria } from "@/operar/senales/historia";
import { mediasDe50y200 } from "@/operar/senales/medias";
import { MINIMO_CIERRES_HISTORIA, MINIMO_CIERRES_TENDENCIA, VENTANA_DIAS_HISTORIA } from "@/operar/senales/minimo-cierres";
import { senalTendencia, type CierreDelDia } from "@/operar/senales/tendencia";
import type { UmbralesSenales } from "@/operar/senales/tipos";
import { D } from "./apoyo/tarifas.ficticio";
import { filaDe } from "./apoyo/umbrales.ficticio";

// La función de las medias, con su cuerpo real pero espiable: la 5 y la 6 tienen que leer SU resultado (D8).
vi.mock("@/operar/senales/medias", async (importar) => {
  const real = await importar<typeof import("@/operar/senales/medias")>();
  return { ...real, mediasDe50y200: vi.fn(real.mediasDe50y200) };
});

const DIA_MS = 86_400_000;
const HOY = "2026-12-15";
const HOY_MS = Date.UTC(2026, 11, 15);
const diaAtras = (n: number): string => new Date(HOY_MS - n * DIA_MS).toISOString().slice(0, 10);
const cierre = (atras: number, precio: number | string): CierreDelDia => ({ dia: diaAtras(atras), precio: D(precio) });
const ascendente = (cierres: readonly CierreDelDia[]): readonly CierreDelDia[] => [...cierres].sort((a, b) => (a.dia < b.dia ? -1 : 1));
/** `n` cierres en días seguidos: hoy, ayer, … hoy−(n−1). Todos a `base`, salvo los de `puntuales` (clave: días atrás). */
const serie = (n: number, puntuales: Readonly<Record<number, number | string>> = {}, base: number | string = 150): readonly CierreDelDia[] =>
  ascendente(Array.from({ length: n }, (_, atras) => cierre(atras, puntuales[atras] ?? base)));

const FILA: UmbralesSenales = await filaDe({ historiaDistanciaPctAviso: 10 });
const entrada = (cierres: readonly CierreDelDia[], precio: string, umbrales: UmbralesSenales | null = FILA): EntradaHistoria => ({ cierres, hoy: HOY, precio: D(precio), umbrales });

/** 231 cierres en la ventana: máximo 200 (hace 220 días), mínimo 100 (hace 215), el resto a 150. Las dos medias dan 150 (los extremos quedan fuera de los últimos 200). */
const RANGO = serie(231, { 220: 200, 215: 100 });

describe("señal 5 · los mínimos de historia no son umbrales editables", () => {
  it("200 cierres en 365 días para la 5; 250 para la 6; no comparten constante", () => {
    expect(MINIMO_CIERRES_HISTORIA).toBe(200);
    expect(VENTANA_DIAS_HISTORIA).toBe(365);
    expect(MINIMO_CIERRES_TENDENCIA).toBe(250);
  });
});

describe("señal 5 · el borde de la historia: 199 y 200 cierres dentro de la ventana", () => {
  it("199 cierres: SIN_DATO HISTORIA_INSUFICIENTE, con el umbral a la vista", () => {
    const s = senalHistoria(entrada(serie(199), "150"));
    expect(s).toMatchObject({ clave: "historia", estado: "SIN_DATO", color: "NEUTRO", valor: null, motivoSinDato: "HISTORIA_INSUFICIENTE", umbral: { clave: "historia", valor: "10", unidad: "%" } });
  });
  it("200 cierres: con valor, y cuenta los 200", () => {
    const s = senalHistoria(entrada(serie(200, { 199: 200, 198: 100 }), "150"));
    expect(s.estado).toBe("SIN_AVISO");
    expect(s.valor?.cierresEnVentana).toBe(200);
  });
  it("los cierres de antes de la ventana no cuentan: 199 dentro y 100 fuera siguen siendo 199", () => {
    const viejos = Array.from({ length: 100 }, (_, i) => cierre(400 + i, 150));
    expect(senalHistoria(entrada(ascendente([...serie(199), ...viejos]), "150")).motivoSinDato).toBe("HISTORIA_INSUFICIENTE");
  });
  it("200 dentro y 100 fuera: cuenta 200, no 300", () => {
    const viejos = Array.from({ length: 100 }, (_, i) => cierre(400 + i, 150));
    expect(senalHistoria(entrada(ascendente([...serie(200), ...viejos]), "150")).valor?.cierresEnVentana).toBe(200);
  });
});

describe("señal 5 · la ventana es (hoy−365, hoy]: el cierre de hace 364, 365 y 366 días", () => {
  // 199 cierres seguidos (hoy … hace 198 días) y uno más, suelto, con precio 500 (el máximo si entra).
  const con199y = (atras: number): readonly CierreDelDia[] => ascendente([...serie(199), cierre(atras, 500)]);
  it("hace 364 días: entra (son 200 cierres) y es el máximo", () => {
    const s = senalHistoria(entrada(con199y(364), "150"));
    expect(s.valor?.cierresEnVentana).toBe(200);
    expect(s.valor?.maximo52).toEqual({ precio: "500", dia: diaAtras(364) });
  });
  it("hace 365 días: NO entra (quedan 199: historia insuficiente)", () => {
    expect(senalHistoria(entrada(con199y(365), "150")).motivoSinDato).toBe("HISTORIA_INSUFICIENTE");
  });
  it("hace 366 días: NO entra (quedan 199: historia insuficiente)", () => {
    expect(senalHistoria(entrada(con199y(366), "150")).motivoSinDato).toBe("HISTORIA_INSUFICIENTE");
  });
  it.each([365, 366])("con 200 cierres dentro, el de hace %i días no entra ni en la cuenta ni en el máximo", (atras) => {
    const s = senalHistoria(entrada(ascendente([...serie(200), cierre(atras, 500)]), "150"));
    expect(s.valor?.cierresEnVentana).toBe(200);
    expect(s.valor?.maximo52).toEqual({ precio: "150", dia: diaAtras(0) });
  });
  it("el cierre de hoy entra (la ventana incluye hoy)", () => {
    const s = senalHistoria(entrada(serie(200, { 0: 500 }), "150"));
    expect(s.valor?.maximo52).toEqual({ precio: "500", dia: HOY });
  });
});

describe("señal 5 · el aviso es estricto (menos del 10 %) y vale en las dos puntas", () => {
  it("justo a 10 % del máximo: NO avisa", () => {
    const s = senalHistoria(entrada(RANGO, "180"));
    expect(s).toMatchObject({ estado: "SIN_AVISO", color: "NEUTRO", umbral: { clave: "historia", valor: "10", unidad: "%" } });
    expect(s.valor?.distanciaMaximoPct).toBe("10");
  });
  it("a 9,99 % del máximo: avisa, en rojo", () => {
    const s = senalHistoria(entrada(RANGO, "180.02"));
    expect(s).toMatchObject({ estado: "AVISO", color: "ROJO" });
    expect(s.valor?.distanciaMaximoPct).toBe("9.99");
  });
  it("justo a 10 % del mínimo: NO avisa", () => {
    const s = senalHistoria(entrada(RANGO, "110"));
    expect(s.estado).toBe("SIN_AVISO");
    expect(s.valor?.distanciaMinimoPct).toBe("10");
  });
  it("a 9,99 % del mínimo: avisa", () => {
    const s = senalHistoria(entrada(RANGO, "109.99"));
    expect(s).toMatchObject({ estado: "AVISO", color: "ROJO" });
    expect(s.valor?.distanciaMinimoPct).toBe("9.99");
  });
  it("en el medio del rango: sin aviso", () => {
    expect(senalHistoria(entrada(RANGO, "150")).estado).toBe("SIN_AVISO");
  });
  it("el umbral sale de la fila, no de una constante: con 5 %, 5 % exacto no avisa y 4,99 % sí", async () => {
    const fila5 = await filaDe({ historiaDistanciaPctAviso: 5 });
    expect(senalHistoria(entrada(RANGO, "190", fila5))).toMatchObject({ estado: "SIN_AVISO", umbral: { valor: "5" } });
    expect(senalHistoria(entrada(RANGO, "190.02", fila5)).estado).toBe("AVISO");
  });
});

describe("señal 5 · sobre el máximo y bajo el mínimo también avisan (está más cerca que 10 %)", () => {
  it("sobre el máximo (210 con máximo 200): avisa, fuera del rango, a −5 % del máximo", () => {
    const s = senalHistoria(entrada(RANGO, "210"));
    expect(s).toMatchObject({ estado: "AVISO", color: "ROJO" });
    expect(s.valor).toMatchObject({ extremoCercano: "MAXIMO", distanciaCercanaPct: "-5", fueraDelRango: true, distanciaMaximoPct: "-5" });
  });
  it("muy sobre el máximo (400): sigue avisando", () => {
    const s = senalHistoria(entrada(RANGO, "400"));
    expect(s.estado).toBe("AVISO");
    expect(s.valor).toMatchObject({ extremoCercano: "MAXIMO", distanciaCercanaPct: "-100", fueraDelRango: true });
  });
  it("bajo el mínimo (90 con mínimo 100): avisa, fuera del rango, a −10 % del mínimo", () => {
    const s = senalHistoria(entrada(RANGO, "90"));
    expect(s).toMatchObject({ estado: "AVISO", color: "ROJO" });
    expect(s.valor).toMatchObject({ extremoCercano: "MINIMO", distanciaCercanaPct: "-10", fueraDelRango: true, distanciaMinimoPct: "-10" });
  });
  it("muy bajo el mínimo (1): sigue avisando", () => {
    const s = senalHistoria(entrada(RANGO, "1"));
    expect(s.estado).toBe("AVISO");
    expect(s.valor).toMatchObject({ extremoCercano: "MINIMO", distanciaCercanaPct: "-99", fueraDelRango: true });
  });
  it("justo en el máximo y justo en el mínimo: avisan (0 %), pero no están fuera del rango", () => {
    const enMax = senalHistoria(entrada(RANGO, "200"));
    expect(enMax.estado).toBe("AVISO");
    expect(enMax.valor).toMatchObject({ extremoCercano: "MAXIMO", distanciaCercanaPct: "0", fueraDelRango: false });
    const enMin = senalHistoria(entrada(RANGO, "100"));
    expect(enMin.estado).toBe("AVISO");
    expect(enMin.valor).toMatchObject({ extremoCercano: "MINIMO", distanciaCercanaPct: "0", fueraDelRango: false });
  });
  it("dentro del rango: la distancia que se muestra es la del extremo más cercano, y no está fuera", () => {
    const cercaDelMax = senalHistoria(entrada(RANGO, "195")).valor;
    expect(cercaDelMax).toMatchObject({ extremoCercano: "MAXIMO", distanciaCercanaPct: "2.5", fueraDelRango: false });
    const cercaDelMin = senalHistoria(entrada(RANGO, "104")).valor;
    expect(cercaDelMin).toMatchObject({ extremoCercano: "MINIMO", distanciaCercanaPct: "4", fueraDelRango: false });
  });
  it("empate entre las dos distancias: el extremo que se muestra es el máximo", () => {
    const rango = serie(231, { 220: 150, 215: 100 }, 125);
    expect(senalHistoria(entrada(rango, "120")).valor).toMatchObject({ extremoCercano: "MAXIMO", distanciaCercanaPct: "20" });
    expect(senalHistoria(entrada(rango, "119")).valor).toMatchObject({ extremoCercano: "MINIMO", distanciaCercanaPct: "19" });
  });
});

describe("señal 5 · las distancias son contra el precio de la orden, no contra el último cierre", () => {
  it("precio de la orden 195, último cierre 150: a 2,5 % del máximo (con el cierre serían 25 %)", () => {
    const s = senalHistoria(entrada(RANGO, "195"));
    expect(s.estado).toBe("AVISO");
    expect(s.valor).toMatchObject({ distanciaMaximoPct: "2.5", distanciaMinimoPct: "95", distanciaMedia50Pct: "30", distanciaMedia200Pct: "30" });
  });
  it("la distancia a las medias es (precio − media) / media: bajo la media sale negativa", () => {
    expect(senalHistoria(entrada(RANGO, "120")).valor).toMatchObject({ distanciaMedia50Pct: "-20", distanciaMedia200Pct: "-20" });
  });
  it("sin terminar en cero: 160 sobre una media de 150 es 6,6666666666666666667 % (20 cifras significativas)", () => {
    expect(senalHistoria(entrada(RANGO, "160")).valor?.distanciaMedia50Pct).toBe("6.6666666666666666667");
  });
});

describe("señal 5 · el valor trae lo que se usó", () => {
  it("los cierres de la ventana, el máximo y el mínimo con su día", () => {
    const s = senalHistoria(entrada(RANGO, "150"));
    expect(s.valor).toMatchObject({
      cierresEnVentana: 231,
      maximo52: { precio: "200", dia: diaAtras(220) },
      minimo52: { precio: "100", dia: diaAtras(215) },
    });
  });
  it("el máximo y el mínimo se miran solo dentro de la ventana", () => {
    const s = senalHistoria(entrada(ascendente([...RANGO, cierre(400, 900), cierre(401, 1)]), "150"));
    expect(s.valor).toMatchObject({ cierresEnVentana: 231, maximo52: { precio: "200" }, minimo52: { precio: "100" } });
  });
  it("si el máximo o el mínimo se repiten, queda el día más reciente", () => {
    const s = senalHistoria(entrada(serie(231, { 220: 200, 210: 200, 215: 100, 205: 100 }), "150"));
    expect(s.valor).toMatchObject({ maximo52: { dia: diaAtras(210) }, minimo52: { dia: diaAtras(205) } });
  });
  it("las medias de 50 y 200 salen en el valor, y NO avisan: un precio sobre la media, lejos de los extremos, no avisa", () => {
    const rango = serie(231, { 220: 1000, 215: 10, 0: 150 }, 150);
    const s = senalHistoria(entrada(rango, "150"));
    expect(s.estado).toBe("SIN_AVISO");
    expect(s.valor).toMatchObject({ media50: "150", media200: "150", distanciaMedia50Pct: "0", distanciaMedia200Pct: "0" });
  });
  it("las medias son de los últimos 50 y 200 cierres, en Decimal exacto", () => {
    const s = senalHistoria(entrada(serie(231, { 220: 200, 215: 100 }, 150).map((c) => (c.dia >= diaAtras(49) ? { ...c, precio: D("120") } : c)), "150"));
    expect(s.valor).toMatchObject({ media50: "120", media200: "142.5" });
  });
});

describe("señal 5 · sin fila de umbrales y sin historia", () => {
  it("sin fila de umbrales: SIN_DATO SIN_UMBRALES, sin umbral ni valor", () => {
    const s = senalHistoria(entrada(RANGO, "150", null));
    expect(s).toMatchObject({ clave: "historia", estado: "SIN_DATO", color: "NEUTRO", valor: null, umbral: null, motivoSinDato: "SIN_UMBRALES" });
  });
  it("sin fila y sin historia: gana SIN_UMBRALES (GATE #3)", () => {
    expect(senalHistoria(entrada(serie(2), "150", null)).motivoSinDato).toBe("SIN_UMBRALES");
  });
  it("la especie con 2 cierres: HISTORIA_INSUFICIENTE", () => {
    expect(senalHistoria(entrada(serie(2), "150"))).toMatchObject({ estado: "SIN_DATO", valor: null, motivoSinDato: "HISTORIA_INSUFICIENTE" });
  });
  it("sin ningún cierre: HISTORIA_INSUFICIENTE", () => {
    expect(senalHistoria(entrada([], "150")).motivoSinDato).toBe("HISTORIA_INSUFICIENTE");
  });
});

describe("señal 5 · defectos de quien llama", () => {
  it("cierres desordenados o repetidos lanzan RangeError", () => {
    const [a, b] = serie(2);
    expect(() => senalHistoria(entrada([b, a], "150"))).toThrow(RangeError);
    expect(() => senalHistoria(entrada([a, a], "150"))).toThrow(RangeError);
  });
  it("un cierre que no es mayor que cero lanza RangeError", () => {
    expect(() => senalHistoria(entrada([cierre(1, "0"), cierre(0, "150")], "150"))).toThrow(RangeError);
  });
  it("un cierre posterior a hoy lanza RangeError (el lector lee hasta hoy)", () => {
    expect(() => senalHistoria(entrada([...serie(200), cierre(-1, "150")].sort((a, b) => (a.dia < b.dia ? -1 : 1)), "150"))).toThrow(RangeError);
  });
  it.each(["2026-13-45", "2026-02-30", "15-12-2026", ""])("«%s» no es un día de hoy válido: RangeError", (hoy) => {
    expect(() => senalHistoria({ ...entrada(RANGO, "150"), hoy })).toThrow(RangeError);
  });
  it.each(["0", "-1"])("el precio de la orden %s lanza RangeError", (precio) => {
    expect(() => senalHistoria(entrada(RANGO, precio))).toThrow(RangeError);
  });
  it("un precio que no es Decimal lanza RangeError", () => {
    expect(() => senalHistoria({ ...entrada(RANGO, "150"), precio: 150 as never })).toThrow(RangeError);
  });
  it("un precio con más decimales de los que se guardan lanza RangeError", () => {
    expect(() => senalHistoria(entrada(RANGO, "150.1234567"))).toThrow(RangeError);
  });
  it("el defecto gana también sin fila de umbrales", () => {
    expect(() => senalHistoria(entrada(RANGO, "0", null))).toThrow(RangeError);
  });
  it("la señal sale de un constructor: validarSenal la acepta y queda congelada", () => {
    const s = senalHistoria(entrada(RANGO, "150"));
    expect(() => validarSenal(s)).not.toThrow();
    expect(Object.isFrozen(s)).toBe(true);
  });
});

describe("medias de 50 y 200 · UNA sola función para la 5 y la 6 (D8)", () => {
  // Serie de 260 cierres seguidos que termina hoy: la 5 y la 6 la leen completa (en 365 días caben los 260).
  const comun = serie(260, {}, 100).map((c, i) => ({ ...c, precio: D(100 + (i % 17) + (i >= 210 ? 30 : 0)) }));

  it("la función calcula la media de los últimos 50 y de los últimos 200, en Decimal exacto", () => {
    const m = mediasDe50y200(serie(260, { 0: "100.1" }, 100));
    expect(m.media50.toFixed()).toBe("100.002");
    expect(m.media200.toFixed()).toBe("100.0005");
  });
  it("con menos de 200 cierres lanza RangeError (dividiría por de más)", () => {
    expect(() => mediasDe50y200(serie(199))).toThrow(RangeError);
  });
  it("la 5 y la 6 muestran las mismas dos cifras de la misma serie", () => {
    const cinco = senalHistoria(entrada(comun, "130")).valor;
    const seis = senalTendencia({ cierres: comun }).valor;
    expect(cinco?.media50).toBe(seis?.media50);
    expect(cinco?.media200).toBe(seis?.media200);
    expect(cinco?.media50).toBe(comun.slice(-50).reduce((s, c) => s.add(c.precio), D(0)).div(50).toFixed());
  });
  it("la 5 lee el resultado de la función compartida (un centinela entra en su valor)", () => {
    vi.mocked(mediasDe50y200).mockReturnValueOnce({ media50: D("777"), media200: D("888") });
    const v = senalHistoria(entrada(comun, "130")).valor;
    expect(v).toMatchObject({ media50: "777", media200: "888", distanciaMedia50Pct: D("130").sub(777).mul(100).div(777).toSignificantDigits(20).toFixed() });
  });
  it("la 6 lee el resultado de la misma función (un centinela entra en su valor)", () => {
    vi.mocked(mediasDe50y200).mockReturnValueOnce({ media50: D("777"), media200: D("888") });
    expect(senalTendencia({ cierres: comun }).valor).toMatchObject({ media50: "777", media200: "888", tendencia: "BAJA" });
  });
  it("cada señal llama a la función una vez", () => {
    vi.mocked(mediasDe50y200).mockClear();
    senalHistoria(entrada(comun, "130"));
    expect(vi.mocked(mediasDe50y200)).toHaveBeenCalledTimes(1);
    senalTendencia({ cierres: comun });
    expect(vi.mocked(mediasDe50y200)).toHaveBeenCalledTimes(2);
  });
});
