// El resultado del simulador en PALABRAS SIMPLES (todo texto visible, en los dos modos; «Ver detalle» queda técnico): las frases exactas con sus
// cifras para cada fila del inventario, el barrido de jerga sobre la matriz de casos, el control positivo y el lenguaje de consejo. Las cifras salen
// de los datos del punto y de los bordes de los tramos, redondeadas con la misma función que `rangoDe`; nada se inventa. Datos inventados.
import { describe, expect, it } from "vitest";
import { itemsDondeMirar } from "@/app/operar/practico/donde-mirar";
import { aVistaPractica } from "@/app/operar/practico/vista";
import type { ClavePunto, LadoDelCambio, PuntoCambio, Rango, TipoCambio } from "@/analisis/puntos/tipos";
import { D } from "../simulador/apoyo/estado.ficticio";
import { prohibidasEn } from "../informe/lenguaje";
import { entradaCompleta, especieConHistoria } from "./apoyo/entrada-vista";
import { CAIDA_CONDICIONAL, esHallazgoDeLinea, LINEA } from "./apoyo/linea";
import { matriz } from "./apoyo/matriz";
import { textos } from "./apoyo/hojas";

const NOMBRES = new Map([["id-a", "FICTICIA-A"]]);
const N = "«FICTICIA-A»";
const lado = (rango: Rango, medido: number): LadoDelCambio => ({ rango, importancia: "MEDIA", medido });
function cambio(clave: ClavePunto, tipo: TipoCambio, antes: LadoDelCambio | null, despues: LadoDelCambio | null): PuntoCambio {
  const sujeto = clave === "PUNTO_CONCENTRACION" || clave === "PROBABILIDAD_BAJO_APORTADO" ? ({ tipo: "PORTAFOLIO" } as const) : ({ tipo: "ESPECIE", instrumentoId: "id-a" } as const);
  return { clave, sujeto, cambio: tipo, antes, despues, importancia: "MEDIA", pesoEspecie: 0.3 };
}
const frase = (c: PuntoCambio) => itemsDondeMirar([c], NOMBRES).items[0]!.frase;
const vista = (c = {}) => aVistaPractica(entradaCompleta(c));

describe("«Dónde mirar» en palabras simples", () => {
  describe("el peso de la especie", () => {
    it("aparece: «sería más del 40 % de sus acciones», con el borde del tramo de hoy (nunca una cifra inventada)", () => {
      expect(frase(cambio("PESO_ESPECIE", "APARECE", null, lado("MUY_ELEVADO", 0.4513)))).toBe(`${N} sería más del 40 % de sus acciones (hoy está en 25 % o menos)`);
      expect(frase(cambio("PESO_ESPECIE", "APARECE", null, lado("ELEVADO", 0.3)))).toBe(`${N} sería más del 25 % de sus acciones (hoy está en 25 % o menos)`);
    });
    it("sube o baja: la cifra de los dos lados", () => {
      expect(frase(cambio("PESO_ESPECIE", "SUBE", lado("ELEVADO", 0.3), lado("MUY_ELEVADO", 0.4513)))).toBe(`${N} pasaría de 30,00 % a 45,13 % de sus acciones`);
      expect(frase(cambio("PESO_ESPECIE", "BAJA", lado("MUY_ELEVADO", 0.4513), lado("ELEVADO", 0.3)))).toBe(`${N} pasaría de 45,13 % a 30,00 % de sus acciones`);
    });
    it("desaparece: «quedaría en 25 % o menos», con lo que es hoy", () => {
      expect(frase(cambio("PESO_ESPECIE", "DESAPARECE", lado("ELEVADO", 0.3), null))).toBe(`${N} quedaría en 25 % o menos de sus acciones (hoy 30,00 %)`);
    });
  });

  describe("la concentración", () => {
    it("sin «como si fueran N especies»: solo «algo concentradas» o «muy concentradas»", () => {
      expect(frase(cambio("PUNTO_CONCENTRACION", "APARECE", null, lado("MODERADA", 0.2)))).toBe("Sus acciones quedarían algo concentradas en pocas especies");
      expect(frase(cambio("PUNTO_CONCENTRACION", "APARECE", null, lado("ELEVADA", 0.3)))).toBe("Sus acciones quedarían muy concentradas en pocas especies");
      expect(frase(cambio("PUNTO_CONCENTRACION", "SUBE", lado("MODERADA", 0.2), lado("ELEVADA", 0.3)))).toBe("Sus acciones pasarían de algo concentradas a muy concentradas en pocas especies");
      expect(frase(cambio("PUNTO_CONCENTRACION", "BAJA", lado("ELEVADA", 0.3), lado("MODERADA", 0.2)))).toBe("Sus acciones pasarían de muy concentradas a algo concentradas en pocas especies");
      expect(frase(cambio("PUNTO_CONCENTRACION", "DESAPARECE", lado("ELEVADA", 0.3), null))).toBe("Sus acciones dejarían de estar muy concentradas en pocas especies");
    });
  });

  describe("lo que la especie mueve el portafolio (la contribución al riesgo)", () => {
    it("«mueve su portafolio N veces lo que pesa»", () => {
      expect(frase(cambio("PUNTO_CONTRIBUCION_RIESGO", "APARECE", null, lado("MUY_DESPROPORCIONADA", 2.31)))).toBe(`${N} movería su portafolio 2,31 veces lo que pesa (hoy, menos de 1,50 veces)`);
      expect(frase(cambio("PUNTO_CONTRIBUCION_RIESGO", "SUBE", lado("DESPROPORCIONADA", 1.6), lado("MUY_DESPROPORCIONADA", 2.31)))).toBe(`${N} pasaría de mover su portafolio 1,60 veces lo que pesa a 2,31 veces`);
      expect(frase(cambio("PUNTO_CONTRIBUCION_RIESGO", "DESAPARECE", lado("DESPROPORCIONADA", 1.6), null))).toBe(`${N} dejaría de mover su portafolio 1,50 veces o más lo que pesa (hoy 1,60 veces)`);
    });
  });

  describe("el efecto de una caída", () => {
    it("se dice con «su mayor caída registrada» y «del total de sus acciones»", () => {
      expect(frase(cambio("PUNTO_EFECTO_CAIDA", "APARECE", null, lado("GRANDE", 0.1234)))).toBe(`Si ${N} cae como en su mayor caída registrada, usted perdería 12,34 % del total de sus acciones (hoy, menos de 5 %)`);
      expect(frase(cambio("PUNTO_EFECTO_CAIDA", "SUBE", lado("MEDIANO", 0.06), lado("GRANDE", 0.1234)))).toBe(`Si ${N} cae como en su mayor caída registrada, pasaría de perder 6,00 % a perder 12,34 % del total de sus acciones`);
      expect(frase(cambio("PUNTO_EFECTO_CAIDA", "DESAPARECE", lado("MEDIANO", 0.06), null))).toBe(`Si ${N} cae como en su mayor caída registrada, usted perdería menos de 5 % del total de sus acciones (hoy 6,00 %)`);
    });
  });

  describe("la probabilidad de quedar por debajo", () => {
    const FIN = "a 12 meses terminaría con menos de lo que tiene hoy en su portafolio";
    it("se mide contra lo que tiene HOY en su portafolio (nunca contra «la plata que puso» ni «lo aportado»)", () => {
      expect(frase(cambio("PROBABILIDAD_BAJO_APORTADO", "APARECE", null, lado("ELEVADA", 0.3371)))).toBe(`En 34 de cada 100 escenarios, ${FIN} (hoy, menos de 10 de cada 100)`);
      expect(frase(cambio("PROBABILIDAD_BAJO_APORTADO", "SUBE", lado("INTERMEDIA", 0.1537), lado("ELEVADA", 0.3371)))).toBe(`En 34 de cada 100 escenarios, ${FIN} (hoy, 15 de cada 100)`);
      expect(frase(cambio("PROBABILIDAD_BAJO_APORTADO", "DESAPARECE", lado("INTERMEDIA", 0.1537), null))).toBe(`En menos de 10 de cada 100 escenarios, ${FIN} (hoy, 15 de cada 100)`);
    });
    it("redondea como `rangoDe` (la misma función) y a la mitad hacia arriba", () => {
      // 0,145 son 14,5 de cada 100: 15 (no 14, que daría el binario 14,499…); y el ruido más allá del 8.º decimal no cuenta.
      expect(frase(cambio("PROBABILIDAD_BAJO_APORTADO", "APARECE", null, lado("INTERMEDIA", 0.145)))).toContain("En 15 de cada 100");
      expect(frase(cambio("PROBABILIDAD_BAJO_APORTADO", "APARECE", null, lado("ELEVADA", 0.29999999999)))).toContain("En 30 de cada 100");
    });
  });

  it("sin cambios: «Con esta operación ninguna medida cambia de nivel»; solo con reglas, con su salvedad", () => {
    expect(itemsDondeMirar([], NOMBRES).vacio).toBe("Con esta operación ninguna medida cambia de nivel");
    const regla = cambio("REGLA_TOCADA", "APARECE", null, lado("TOCADA", 0));
    expect(itemsDondeMirar([regla], NOMBRES).vacio).toBe("Fuera de las reglas de su plan, ninguna medida cambia de nivel con esta operación");
  });
});

describe("el riesgo del portafolio y la historia de la especie en palabras simples", () => {
  const riesgo = (antes: number, despues: number) => vista({ analisis: { ...entradaCompleta().analisis!, volatilidad: { antes, despues } } }).riesgo;

  it("el título: «Qué tanto se mueve su portafolio»", () => {
    expect(riesgo(0.184, 0.19).titulo).toBe("Qué tanto se mueve su portafolio");
  });
  it("tramos: casi igual (menos de 0,5 puntos), un poco (menos de 3) y bastante (3 o más), con los bordes", () => {
    const l = (a: number, d: number) => riesgo(a, d).lineas[0];
    expect(l(0.184, 0.1881)).toBe("Casi igual: de 18,40 % a 18,81 %");
    expect(l(0.184, 0.189)).toBe("Un poco más: de 18,40 % a 18,90 %");
    expect(l(0.184, 0.179)).toBe("Un poco menos: de 18,40 % a 17,90 %");
    expect(l(0.184, 0.213)).toBe("Un poco más: de 18,40 % a 21,30 %");
    expect(l(0.184, 0.214)).toBe("Bastante más: de 18,40 % a 21,40 %");
    expect(l(0.184, 0.154)).toBe("Bastante menos: de 18,40 % a 15,40 %");
    expect(l(0.184, 0.155)).toBe("Un poco menos: de 18,40 % a 15,50 %");
  });

  it("qué tanto se mueve el precio: sin «volatilidad»", () => {
    const h = vista().historia.lineas.join(" | ");
    expect(h).toMatch(/Qué tanto se mueve el precio: según su historia de precios, en un año suele variar alrededor de \d+,\d{2} % arriba o abajo/);
    const base = especieConHistoria();
    if (base.estado !== "OK") throw new Error("se esperaba OK");
    expect(vista({ especie: { ...base, volatilidadAnual: null } }).historia.lineas).toContain("Qué tanto se mueve el precio: no se calcula con su historia");
  });

  it("historia corta: «para calcular cambios, mínimo, máximo y movimiento del precio»", () => {
    expect(vista({ especie: { estado: "HISTORIA_CORTA", dias: 100 } }).historia.lineas).toEqual(["Historia corta: 100 días con cierre; hacen falta 250 para calcular cambios, mínimo, máximo y movimiento del precio."]);
  });

  it("dónde queda el límite en el rango del año: cerca del mínimo (25 % o menos), a mitad de camino y cerca del máximo (75 % o más)", () => {
    const base = especieConHistoria();
    if (base.estado !== "OK" || base.rango === null) throw new Error("se esperaba un rango");
    const con = (posicion: number) => vista({ especie: { ...base, rango: { ...base.rango!, posicion, lado: "DENTRO" } } }).historia.lineas.find((l) => l.startsWith("Mínimo"))!;
    expect(con(0.25)).toMatch(/ · su precio límite está cerca del mínimo del año \(25 % del camino entre el mínimo y el máximo\)$/);
    expect(con(0.26)).toMatch(/ · su precio límite está a mitad de camino \(26 % del camino entre el mínimo y el máximo\)$/);
    expect(con(0.74)).toMatch(/ · su precio límite está a mitad de camino \(74 % del camino/);
    expect(con(0.75)).toMatch(/ · su precio límite está cerca del máximo del año \(75 % del camino entre el mínimo y el máximo\)$/);
    expect(con(0)).toMatch(/cerca del mínimo del año \(0 % del camino/);
  });

  it("la cifra y la palabra no se contradicen: la posición se redondea una vez (0,2501 es 25 %, 0,745 es 75 %)", () => {
    const base = especieConHistoria();
    if (base.estado !== "OK" || base.rango === null) throw new Error("se esperaba un rango");
    const con = (posicion: number) => vista({ especie: { ...base, rango: { ...base.rango!, posicion, lado: "DENTRO" } } }).historia.lineas.find((l) => l.startsWith("Mínimo"))!;
    expect(con(0.2501)).toMatch(/cerca del mínimo del año \(25 % del camino/);
    expect(con(0.745)).toMatch(/cerca del máximo del año \(75 % del camino/);
    expect(con(0.744)).toMatch(/a mitad de camino \(74 % del camino/);
  });

  it("con un evento: no se muestran el mínimo ni el máximo del año, y dice por qué", () => {
    const base = especieConHistoria();
    if (base.estado !== "OK") throw new Error("se esperaba OK");
    expect(vista({ especie: { ...base, estado: "CON_EVENTO", rango: null } }).historia.lineas).toContain("No se muestran el mínimo ni el máximo del año: una escisión o un salto de precio distorsiona los cierres guardados.");
  });

  it("la proyección: «en 9 de cada 10 escenarios simulados el precio queda entre $ a y $ c; la mitad queda por debajo de $ b»", () => {
    const l = vista().proyeccion.lineas;
    expect(l[0]).toBe("A 3 meses: en 9 de cada 10 escenarios simulados el precio queda entre $ 3.800 y $ 5.601; la mitad queda por debajo de $ 4.650");
    expect(l[1]).toBe("A 12 meses: en 9 de cada 10 escenarios simulados el precio queda entre $ 3.100 y $ 7.200; la mitad queda por debajo de $ 4.901");
    expect(l[2]).toBe("Escenarios simulados con la historia de precios de la acción, desde $ 4.560,5 (su último cierre). No es una predicción; no cuentan los dividendos.");
    expect(vista({ precioEscrito: D("4600"), proyeccion: { estado: "OK", referencia: 4600, puntos: [{ mes: 3, p5: 1, p50: 2, p95: 3 }] } }).proyeccion.lineas.at(-1)).toBe("Escenarios simulados con la historia de precios de la acción, desde $ 4.600 (el precio de trii Pro que escribió). No es una predicción; no cuentan los dividendos.");
  });
});

describe("barrido de jerga sobre la matriz de casos", () => {
  const JERGA = /\b(HHI|umbral(es)?|volatilidad|percentil(es)?|contribuci[oó]n|trayectorias?|p5|p50|p95|cambia de rango|desproporci\w*|aportado)\b/i;
  const casos = matriz();
  const todo = casos.flatMap((e) => textos(aVistaPractica(e)));

  it("la matriz es grande y ningún texto visible trae jerga", () => {
    expect(casos.length).toBeGreaterThan(40);
    expect(todo.length).toBeGreaterThan(1500);
    expect(todo.filter((t) => JERGA.test(t))).toEqual([]);
  });

  it("las frases nuevas pasan `prohibidasEn` y las palabras de la línea que no se cruza", () => {
    expect(todo.flatMap(prohibidasEn)).toEqual([]);
    expect(todo.filter(esHallazgoDeLinea)).toEqual([]);
  });

  it("la única excepción es la frase condicional de la caída, con su forma exacta (y no cubre ninguna otra)", () => {
    // La frase real de la caída sí cae en el candado nuevo y sí la cubre la excepción; la de sube o baja no usa «perdería».
    const real = itemsDondeMirar([cambio("PUNTO_EFECTO_CAIDA", "APARECE", null, lado("GRANDE", 0.1234))], NOMBRES).items[0]!.frase;
    expect(LINEA.test(real)).toBe(true);
    expect(CAIDA_CONDICIONAL.test(real)).toBe(true);
    expect(CAIDA_CONDICIONAL.test("Si «X» cae como en su mayor caída registrada, usted perdería 12,34 % del total de sus acciones (hoy, menos de 5 %)")).toBe(true);
    // Lo mismo sin la forma de la excepción, o con otras palabras de predicción, sí es hallazgo.
    for (const mala of ["usted perdería 12,34 % del total de sus acciones", "Si «X» cae, usted perdería mucho", "El precio ganará 5 %", "El precio subirá mañana", "Su portafolio bajará", "Usted ganaría dinero", "Si «X» cae como en su mayor caída registrada, usted ganaría 5 %"]) {
      expect(LINEA.test(mala) && !CAIDA_CONDICIONAL.test(mala), mala).toBe(true);
    }
  });

  it("las frases viejas ya no están", () => {
    const VIEJAS = [/Aumenta:|Disminuye:/, /Riesgo del portafolio/, /Volatilidad anual del precio/, /pasa a ser (elevado|muy elevado|moderada|elevada)/, /de lo aportado/, /Ningún punto cambia de rango/, /p5 \$/, /percentiles 5, 50 y 95/, /su límite queda al/];
    for (const v of VIEJAS) expect(todo.filter((t) => v.test(t)), String(v)).toEqual([]);
  });

  it("control positivo: una vista plantada con jerga o con consejo da hallazgos", () => {
    const plantada = ["La concentración del portafolio (HHI) pasa a ser elevada", "Volatilidad anual del precio: 22,10 %", "p5 $ 1 · p50 $ 2 · p95 $ 3", "Ningún punto cambia de rango", "La contribución de X al riesgo desproporcionada", "La probabilidad de quedar por debajo de lo aportado"];
    expect(plantada.filter((t) => JERGA.test(t))).toHaveLength(plantada.length);
    expect(prohibidasEn("Le conviene vender")).not.toEqual([]);
    expect(LINEA.test("el precio va a bajar")).toBe(true);
  });
});
