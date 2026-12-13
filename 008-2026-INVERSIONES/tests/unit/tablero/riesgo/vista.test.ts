// La vista del riesgo y los puntos para revisar en el TABLERO (BORRADO de /analisis): lo que el motor (src/analisis/) calculó, en
// texto, sin recalcular nada. Concentración, volatilidad del portafolio, matriz de correlación, efecto de una caída, los puntos
// para revisar con su umbral a la vista y los avisos de la historia de precios. Lo que no se calculó se dice en palabras (nunca
// un 0 inventado). Análisis INVENTADOS (ids FICTICIA-*, días de 2021). Puro.
import { describe, expect, it } from "vitest";
import { CLAVES_OBSERVACION, CRITERIOS } from "@/analisis/catalogo";
import { observaciones } from "@/analisis/observaciones";
import { textoUmbral } from "@/app/tablero/riesgo/textos";
import { aVistaRiesgo, type EntradaRiesgo } from "@/app/tablero/riesgo/vista";
import { analisis, analisisConTodo, especie, HOY, riesgo } from "../../analisis/fixtures/analisis.ficticio";
import { D, dia } from "../../analisis/fixtures/portafolio.ficticio";

const NOMBRES = new Map([["FICTICIA-A", "FICTA"], ["FICTICIA-B", "FICTB"], ["FICTICIA-C", "FICTC"], ["FICTICIA-D", "FICTD"]]);
const entrada = (cambios: Partial<EntradaRiesgo> = {}): EntradaRiesgo => ({ analisis: analisis(), observaciones: [], nombres: NOMBRES, ...cambios });
const textos = (v: unknown): string => JSON.stringify(v);

describe("vista del riesgo · portafolio", () => {
  it("concentración, volatilidad de la ventana común y la matriz con sus nombres (null = sin variación)", () => {
    const a = analisis({
      especies: [especie("FICTICIA-A"), especie("FICTICIA-B")],
      concentracion: { especies: 2, primera: { instrumentoId: "FICTICIA-A", peso: 0.5371 }, tresPrimeras: { instrumentoIds: ["FICTICIA-A", "FICTICIA-B"], peso: 1 }, hhi: 0.5027 },
      riesgo: riesgo(["FICTICIA-A", "FICTICIA-B"], [[1, null], [null, 1]]),
    });
    const v = aVistaRiesgo(entrada({ analisis: a }));
    expect(v.portafolio.volatilidad).toBe("21,0 %");
    expect(v.portafolio.ventana).toContain("15-jun-2020");
    expect(v.portafolio.cubierta).toBe("Cubre 100,0 % del valor de las acciones.");
    expect(v.portafolio.concentracion.join(" ")).toContain("FICTA");
    expect(v.portafolio.concentracion.join(" ")).toContain("53,7 %");
    expect(v.portafolio.matriz).toEqual({ ids: ["FICTICIA-A", "FICTICIA-B"], nombres: ["FICTA", "FICTB"], filas: [{ id: "FICTICIA-A", nombre: "FICTA", celdas: ["1,00", "sin variación"] }, { id: "FICTICIA-B", nombre: "FICTB", celdas: ["sin variación", "1,00"] }] });
    expect(v.titulos.volatilidad).toBe("Volatilidad anual de precios diarios");
  });

  it("sin historia común: no hay matriz ni volatilidad, y lo dice", () => {
    const v = aVistaRiesgo(entrada());
    expect(v.portafolio.matriz).toBeNull();
    expect(v.portafolio.volatilidad).toBe("sin historia suficiente");
    expect(v.portafolio.ventana).toBeNull();
    expect(v.portafolio.concentracion).toEqual(["Sin especies con valor."]);
  });

  it("el efecto de una caída como la mayor de cada especie, en pesos y sobre el valor de las acciones", () => {
    const a = analisis({ especies: [especie("FICTICIA-A", { efectoCaida: { pesos: D("-1153.31"), fraccionPortafolio: -0.25 } })] });
    expect(aVistaRiesgo(entrada({ analisis: a })).portafolio.efectos).toEqual([{ id: "FICTICIA-A", nombre: "FICTA", pesos: "−$ 1.153", fraccion: "−25,0 %" }]);
  });

  it("una especie sin caída histórica no sale como «$ 0» en el efecto", () => {
    const a = analisis({ especies: [especie("FICTICIA-A", { efectoCaida: { pesos: D(0), fraccionPortafolio: 0 } })] });
    expect(aVistaRiesgo(entrada({ analisis: a })).portafolio.efectos).toEqual([{ id: "FICTICIA-A", nombre: "FICTA", pesos: "sin caída histórica", fraccion: null }]);
  });

  it("cada fila lleva su id estable (los nombres pueden repetirse)", () => {
    const nombres = new Map([["FICTICIA-A", "Acciones"], ["FICTICIA-B", "Acciones"]]);
    const a = analisis({ especies: [especie("FICTICIA-A"), especie("FICTICIA-B")], riesgo: riesgo(["FICTICIA-A", "FICTICIA-B"], [[1, 0.37], [0.37, 1]]) });
    expect(aVistaRiesgo(entrada({ analisis: a, nombres })).portafolio.matriz!.ids).toEqual(["FICTICIA-A", "FICTICIA-B"]);
  });
});

describe("vista del riesgo · puntos para revisar y avisos", () => {
  const { a, reglas } = analisisConTodo();
  const obs = observaciones(a, { reglas }, dia(HOY));
  const v = aVistaRiesgo(entrada({ analisis: a, observaciones: obs }));

  it("una por observación, en el orden del motor, cada una con su umbral a la vista", () => {
    expect(v.puntos).toHaveLength(obs.length);
    expect(v.puntos.every((p) => p.umbral.startsWith("umbral: "))).toBe(true);
    expect(new Set(obs.map((o) => o.clave))).toEqual(new Set(CLAVES_OBSERVACION));
  });

  it("el umbral sale del catálogo: la concentración dice «más de 25 %» y la correlación «0,80 o más»", () => {
    const de = (clave: string) => v.puntos[obs.findIndex((o) => o.clave === clave)]!;
    expect(de("CONCENTRACION_ALTA").umbral).toBe(`umbral: más de ${CRITERIOS.CONCENTRACION_ALTA.umbral * 100} %`);
    expect(de("CORRELACION_ALTA").umbral).toBe("umbral: 0,80 o más");
    expect(de("REGLA_CERCANA").umbral).toBe(`umbral: ${CRITERIOS.REGLA_CERCANA.umbral} % o menos`);
    expect(de("HISTORIA_INSUFICIENTE").umbral).toBe(`umbral: menos de ${CRITERIOS.HISTORIA_INSUFICIENTE.umbral} días`);
  });

  it("el conector del umbral sale de la comparación del catálogo, no de un texto fijo", () => {
    const esperado: Record<string, RegExp> = { MAYOR_QUE: /^umbral: más de /, MAYOR_O_IGUAL: / o más/, MENOR_QUE: /^umbral: menos de /, DE_CERO_HASTA: / o menos/, VALOR_ABSOLUTO_HASTA: / o menos/, PASA_EL_NIVEL: /nivel/ };
    for (const clave of CLAVES_OBSERVACION) expect(textoUmbral(clave), clave).toMatch(esperado[CRITERIOS[clave].comparacion]!);
  });

  it("los ids opacos no salen en pantalla: se cruzan con los nombres", () => {
    expect(textos(v.puntos)).not.toMatch(/FICTICIA-/);
    expect(textos(v.avisos)).not.toMatch(/FICTICIA-/);
  });

  it("sin observaciones ni avisos: listas vacías", () => {
    const sin = aVistaRiesgo(entrada());
    expect(sin.puntos).toEqual([]);
    expect(sin.avisos).toEqual([]);
  });

  it("los avisos de la historia de precios (faltan días, saltos) salen del motor, en texto", () => {
    const conAviso = analisis({ avisos: [{ codigo: "SALTO_SIN_EVENTO", instrumentoId: "FICTICIA-A", nombre: null, dia: "2021-06-04", dato: null } as never] });
    const avisos = aVistaRiesgo(entrada({ analisis: conAviso })).avisos;
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toContain("FICTA: el 2021-06-04 el precio cambió más de lo que cabe en un día sin un evento registrado");
  });
});

describe("vista del riesgo · composición acciones/fondo/total (lo que mostraba /analisis)", () => {
  const FONDO = "FICTICIA-FIC";
  const PROC = { dia: "2021-06-11", traidoEn: "2021-06-13 07:41", fuente: "sfc:ficticio" };
  const conFondo = { valorTotal: D("52524.74"), pesoAcciones: 0.0878, fondos: [{ instrumentoId: FONDO, valor: D("47911.47"), dia: "2021-06-11", peso: 0.9122 }] };
  const nombres = new Map([...NOMBRES, [FONDO, "Fondo ficticio"]]);

  it("sin fondo: solo la fila de acciones (sin peso) y sin total", () => {
    const c = aVistaRiesgo(entrada()).composicion;
    expect(c.filas).toEqual([{ id: "acciones", nombre: "Acciones", valor: "$ 4.613", peso: null, procedencia: null }]);
    expect(c.total).toBeNull();
    expect(c.sinValor).toBeNull();
  });

  it("con fondo: acciones y fondo con valor y peso, la procedencia del valor de unidad y el total", () => {
    const v = aVistaRiesgo(entrada({ analisis: analisis({ conFondo }), nombres, fondos: { sinValor: [], procedencias: new Map([[FONDO, PROC]]) } }));
    expect(v.composicion.filas).toEqual([
      { id: "acciones", nombre: "Acciones", valor: "$ 4.613", peso: "8,8 %", procedencia: null },
      { id: FONDO, nombre: "Fondo ficticio", valor: "$ 47.911", peso: "91,2 %", procedencia: PROC },
    ]);
    expect(v.composicion.total).toBe("$ 52.525");
    expect(v.composicion.nota).toContain("solo de las acciones");
  });

  it("un fondo sin valor de unidad hasta hoy se nombra en la nota de «sin valor» (no se suma)", () => {
    const v = aVistaRiesgo(entrada({ nombres, fondos: { sinValor: [FONDO], procedencias: new Map() } }));
    expect(v.composicion.sinValor).toBe("Sin un valor en pesos hasta hoy (no se suman): Fondo ficticio.");
  });

  it("con el total en cero el peso no se inventa: «sin valor»", () => {
    const vacio = { valorTotal: D(0), pesoAcciones: null, fondos: [] };
    expect(aVistaRiesgo(entrada({ analisis: analisis({ valorAcciones: D(0), conFondo: vacio }) })).composicion.filas[0]!.peso).toBe("sin valor");
  });

  it("ningún id opaco del fondo sale como texto visible", () => {
    const v = aVistaRiesgo(entrada({ analisis: analisis({ conFondo }), nombres, fondos: { sinValor: [FONDO], procedencias: new Map() } }));
    const c = v.composicion;
    expect(textos([c.filas.map((f) => f.nombre), c.total, c.nota, c.sinValor])).not.toMatch(/FICTICIA-/);
  });
});

describe("vista del riesgo · de qué cierres sale (M4)", () => {
  const cierres = [
    { dia: "2021-06-11", traidoEn: "2021-06-11 18:04", fuente: "yahoo", habilesAtras: 2 },
    { dia: "2021-06-09", traidoEn: "2021-06-09 17:41", fuente: "bvc", habilesAtras: 4 },
  ];
  it("compone los cierres por el más viejo (con su atraso) y dice si hay fechas distintas", () => {
    const c = aVistaRiesgo(entrada({ cierres })).composicion.procedenciaAcciones;
    expect(c?.masVieja).toMatchObject({ dia: "2021-06-09", habilesAtras: 4 });
    expect(c?.mezcladas).toBe(true);
  });
  it("sin cierres (o sin la entrada) no hay procedencia: null, nunca una fecha inventada", () => {
    expect(aVistaRiesgo(entrada({ cierres: [] })).composicion.procedenciaAcciones).toBeNull();
    expect(aVistaRiesgo(entrada()).composicion.procedenciaAcciones).toBeNull();
  });
});

