// @vitest-environment jsdom
// Candado de lenguaje de /operar (frente operar-informe): 008 no recomienda comprar ni vender. Recorre TODO el texto
// (comentarios incluidos) de src/operar/informe/** y src/app/operar/** y la pantalla pintada con todos sus casos, y falla
// si aparece una expresión de consejo o de juicio. «comprar» y «vender» en infinitivo sí pasan: son la acción que el
// dueño escribió en su plan, y el aviso dice «no recomienda comprar ni vender». Con controles positivos: si el detector
// deja de morder (un texto plantado con «le conviene»), esto se pone rojo. Límite: el `detalle` que el dueño escribió en
// una regla escrita (LIBRE) se muestra tal cual, citado («Su regla … dice: «…»»): es su texto, no de 008, y este
// candado no lo puede revisar (viene de la base). Lo que sí revisa: todo lo que escribe el código de la zona.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Operar } from "@/app/operar/Operar";
import { aVistaOperar } from "@/app/operar/serializar";
import { AVISO_DECISION } from "@/app/operar/textos";
import { armarInforme } from "@/operar/informe/armar";
import { HojaDeVida } from "@/app/operar/hoja/HojaDeVida";
import { armarVistaHoja, type EstadoHoja } from "@/app/operar/hoja/vista";
import { calculoDe, datosCerrada, datosCompletos, datosSinCierres, ID, YAHOO } from "../hoja/apoyo-vista.ficticio";
import { dia, entradasCompletas, entradasRaras, HOY } from "./ficticio";
import { prohibidasEn } from "./lenguaje";
import { esLegadoDeLaZona, prohibidasEnFuenteDecision } from "../decision/apoyo/lenguaje-zona";

// En jsdom, `URL` es el del navegador: la ruta sale del texto de import.meta.url.
const SRC = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "src");
// H10: la hoja de vida (la lógica pura y la pantalla) entra a la zona entera; antes solo la cubrían los candados por archivo.
const ZONA = ["operar/informe", "app/operar", "operar/hoja", "operar/guardadas"].map((d) => join(SRC, d));

function archivos(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const ruta = join(dir, n);
    return statSync(ruta).isDirectory() ? archivos(ruta) : /\.(ts|tsx|css)$/.test(n) ? [ruta] : [];
  });
}

/**
 * La otra excepción (HOJA-PI, decidida con su candado tests/unit/operar/hoja/lenguaje-pi.candado.test.ts): los archivos del plegable «Recomendaciones de la
 * IA» de la hoja de vida llevan el sustantivo «recomendación(es)» porque es el nombre de lo que muestran. Solo ese sustantivo y solo en esos archivos:
 * «le recomendamos», «compre», «venda»… siguen mordiendo ahí, y el sustantivo en cualquier otro archivo también. H10-REV MEDIO-4: los tres archivos que cablean
 * el plegable a la pantalla (HojaDeVida.tsx, tipos-vista.ts y vista.ts) YA NO están aquí: su propiedad se llama `iaPrevia` y no nombran el sustantivo; lo que
 * toman del tema lo reexporta el plegable con nombres sin él.
 */
const SUSTANTIVO_DE_LA_HOJA = ["recomendacion", "recomendaciones"];
const ARCHIVOS_DE_RECOMENDACIONES = ["app/operar/hoja/RecomendacionesHoja.tsx", "app/operar/hoja/plegables-hoja.css", "operar/hoja/recomendaciones.ts"].map((r) => join(SRC, r));
const detectar = (ruta: string, t: string): string[] =>
  enZonaDecision(ruta) ? (esLegadoDeLaZona(ruta.split("/").pop()!) ? [] : prohibidasEnFuenteDecision(t)) : ARCHIVOS_DE_RECOMENDACIONES.includes(ruta) ? prohibidasEn(t).filter((p) => !SUSTANTIVO_DE_LA_HOJA.includes(p)) : prohibidasEn(t);

/** Lo que el recorrido encuentra en un árbol de archivos (ruta → texto). */
const hallazgos = (arbol: ReadonlyMap<string, string>): string[] => [...arbol].flatMap(([ruta, t]) => detectar(ruta, t).map((p) => `${ruta}: ${p}`));

/** La zona `[data-decision]` (src/app/operar/decision/), que solo ve el dueño. D-039 fase 1: sin excepciones de frase; solo se deja fuera del barrido el legado hasta F8 (el archivo listado en apoyo/lenguaje-zona.ts). */
const enZonaDecision = (ruta: string): boolean => ruta.startsWith(`${join(SRC, "app", "operar", "decision")}/`);
const leerZona = (): Map<string, string> => new Map(ZONA.flatMap(archivos).map((r) => [r, readFileSync(r, "utf8")]));

describe("el detector muerde (controles positivos)", () => {
  it.each([
    ["Hoy le conviene vender", ["le conviene"]],
    ["HOY LE CONVIENE VENDER", ["le conviene"]],
    ["Usted debería comprar", ["deberia"]],
    ["Usted deberia comprar", ["deberia"]],
    ["Compren ya", ["compren"]],
    ["Venda la mitad", ["venda"]],
    ["Es un buen   momento", ["buen momento"]],
    ["Una oportunidad única", ["oportunidad"]],
    ["Le recomendamos esperar", ["le recomendamos"]],
    ["Nuestra recomendación: comprar", ["recomendacion"]],
    ["Es buen-momento", ["buen momento"]],
    ["Hoy le\u200bconviene", ["le conviene"]],
    ["Le con\u00ADviene vender", ["le conviene"]],
    ["Adquiera más", ["adquiera"]],
    ["Liquide la posición", ["liquide"]],
    ["Reduzca su peso", ["reduzca"]],
    ["Aumente su posición", ["aumente"]],
    ["Mantenga sus acciones", ["mantenga"]],
    ["Espere al cierre", ["espere"]],
    ["Invierta ya", ["invierta"]],
    ["Es hora de vender", ["es hora de"]],
    ["Es el momento", ["es el momento"]],
    ["El mejor momento", ["mejor momento"]],
    ["Tendría que comprar", ["tendria que"]],
    ["Hay que vender", ["hay que"]],
    ["No pierda esta", ["no pierda"]],
    ["Algo imperdible", ["imperdible"]],
    ["Lo ideal es esperar", ["lo ideal es"]],
    ["Lo mejor es vender", ["lo mejor es"]],
    ["Compra ya", ["compra ya"]],
    ["Vende ahora", ["vende ahora"]],
  ] as const)("«%s» → %o", (t, esperado) => {
    expect(prohibidasEn(t)).toEqual(esperado);
  });

  it("un archivo plantado en el árbol de la zona lo pone en rojo", () => {
    const arbol = new Map(leerZona());
    arbol.set(join(SRC, "app/operar/Plantado.tsx"), 'export const X = "Hoy le conviene vender";');
    expect(hallazgos(arbol)).toEqual([`${join(SRC, "app/operar/Plantado.tsx")}: le conviene`]);
  });
});

describe("lo que sí pasa (controles negativos)", () => {
  it.each([
    "Su regla de FICTICIA-A dice: vender 37 acciones si el cierre queda por debajo de $ 4.613,17.",
    "comprar · vender · no actuar",
    AVISO_DECISION,
    "Hoy se cumple",
    "Vendedor y compradores",
    "Ventana de las fechas",
    "acciones de hoy por verificar: faltan compras cargadas",
    "Operar · Proyecciones · entre las especies",
    "Esperado y mantenimiento",
  ])("«%s» no tiene hallazgos", (t) => {
    expect(prohibidasEn(t)).toEqual([]);
  });
});

describe("la zona de /operar no aconseja", () => {
  it("el recorrido ve la zona entera (si no, no probaría nada)", () => {
    const arbol = leerZona();
    expect([...arbol.keys()].filter((r) => r.includes(`${join("src", "operar", "informe")}`)).length).toBeGreaterThanOrEqual(5);
    expect([...arbol.keys()].filter((r) => r.includes(`${join("src", "app", "operar")}`)).length).toBeGreaterThanOrEqual(5);
    expect([...arbol.values()].some((t) => t.includes(AVISO_DECISION))).toBe(true);
  });

  it("ningún archivo de la zona tiene una expresión prohibida, ni en el código ni en los comentarios", () => {
    expect(hallazgos(leerZona())).toEqual([]);
  });

  it.each([
    ["con los precios al día", entradasCompletas, HOY],
    ["con la carga de precios detenida", entradasCompletas, dia("2027-03-26")],
    ["con los casos raros", entradasRaras, HOY],
  ])("la pantalla pintada con todos sus casos (%s) no tiene ninguna", (_caso, armar, hoy) => {
    const html = renderToStaticMarkup(createElement(Operar, { vista: aVistaOperar(armarInforme(armar(), hoy)), soloLectura: false }));
    const raiz = document.createElement("div");
    raiz.innerHTML = html;
    expect(raiz.textContent?.length ?? 0).toBeGreaterThan(500);
    expect(prohibidasEn(raiz.textContent ?? "")).toEqual([]);
    // Los atributos también se leen (lector de pantalla): aria-label, title y alt.
    const atributos = [...raiz.querySelectorAll("[aria-label], [title], [alt]")].flatMap((e) => ["aria-label", "title", "alt"].map((a) => e.getAttribute(a) ?? ""));
    expect(prohibidasEn(atributos.join(" "))).toEqual([]);
  });
});

describe("D-038 R2 · la zona incluye src/operar/guardadas", () => {
  it("el recorrido ve los archivos del dominio guardado", () => {
    const rutas = [...leerZona().keys()].filter((r) => r.includes(join("src", "operar", "guardadas")));
    for (const n of ["tipos.ts", "formato.ts", "huella.ts", "fila.ts"]) expect(rutas.some((r) => r.endsWith(`/${n}`)), n).toBe(true);
  });
  it("un archivo plantado en src/operar/guardadas lo pone en rojo", () => {
    const arbol = new Map(leerZona());
    arbol.set(join(SRC, "operar/guardadas/Plantado.ts"), 'export const X = "Es hora de vender";');
    expect(hallazgos(arbol)).toEqual([`${join(SRC, "operar/guardadas/Plantado.ts")}: es hora de`]);
  });
});

describe("H10 · la zona incluye la hoja de vida: src/operar/hoja y src/app/operar/hoja", () => {
  it("el recorrido ve los archivos de la hoja (si no, no probaría nada)", () => {
    const rutas = [...leerZona().keys()];
    expect(rutas.filter((r) => r.includes(join("src", "operar", "hoja"))).length).toBeGreaterThanOrEqual(10);
    expect(rutas.filter((r) => r.includes(join("src", "app", "operar", "hoja"))).length).toBeGreaterThanOrEqual(8);
  });

  it("un archivo plantado en src/operar/hoja lo pone en rojo", () => {
    const arbol = new Map(leerZona());
    arbol.set(join(SRC, "operar/hoja/Plantado.ts"), 'export const X = "Es hora de vender";');
    expect(hallazgos(arbol)).toEqual([`${join(SRC, "operar/hoja/Plantado.ts")}: es hora de`]);
  });

  const ESTADOS: readonly [string, EstadoHoja][] = [
    ["completa", { tipo: "OK", vista: armarVistaHoja({ datos: datosCompletos(), yahoo: YAHOO, calculo: calculoDe(datosCompletos()) }) }],
    ["sin posición", { tipo: "OK", vista: armarVistaHoja({ datos: datosCerrada(), yahoo: null, calculo: calculoDe(datosCerrada(), null) }) }],
    ["datos insuficientes", { tipo: "OK", vista: armarVistaHoja({ datos: datosSinCierres(), yahoo: null, calculo: calculoDe(datosSinCierres(), null) }) }],
    ["turno rechazado", { tipo: "OK", vista: armarVistaHoja({ datos: datosCompletos(), yahoo: YAHOO, calculo: { tipo: "RECHAZADO", motivo: "FRECUENCIA", reintentarEnS: 5 } }) }],
    ["no encontrada", { tipo: "ERROR", codigo: "ESPECIE_NO_ENCONTRADA" }],
    ["error de carga", { tipo: "ERROR", codigo: "LECTURA_FALLIDA" }],
    ["sin elegir", { tipo: "SIN_ELEGIR" }],
  ];
  it.each(ESTADOS)("la hoja pintada (%s), con sus atributos, no aconseja", (_n, estado) => {
    const raiz = document.createElement("div");
    raiz.innerHTML = renderToStaticMarkup(createElement(HojaDeVida, { estado, especies: [{ id: ID, nemotecnico: "FICTICIA-A", cantidad: "60" }], elegida: ID }));
    // «Recomendaciones de la IA» es el nombre de un plegable (el sustantivo), como en su candado por archivo.
    const texto = (raiz.textContent ?? "").replace(/Recomendaciones de la IA/g, "").replace(/Sin recomendaciones todavía/g, "");
    expect(texto.length).toBeGreaterThan(20);
    expect(prohibidasEn(texto)).toEqual([]);
    const atributos = [...raiz.querySelectorAll("[aria-label], [title], [alt]")].flatMap((e) => ["aria-label", "title", "alt"].map((a) => e.getAttribute(a) ?? ""));
    expect(prohibidasEn(atributos.join(" "))).toEqual([]);
  });
});

describe("la zona de la decisión no tiene excepciones de frase; solo el legado hasta F8 queda fuera, por nombre exacto (control positivo, árbol en memoria)", () => {
  const FRASE = "no venda antes de 9-sep-2027";
  const en = (...rutas: string[]) => new Map(rutas.map((r) => [join(SRC, r), `// ${FRASE}`] as const));
  it("la frase que antes era la excepción se marca en TODAS partes, dentro de la zona incluida", () => {
    for (const r of ["app/operar/Plantado.tsx", "operar/practico/Plantado.ts", "operar/informe/Plantado.ts", "app/operar/decision/Plantado.ts", "app/operar/decision/Decision.tsx", "app/operar/decision/textos.ts"]) {
      expect(hallazgos(en(r)), r).toEqual([`${join(SRC, r)}: venda`]);
    }
  });
  it("los rótulos «Espere a» y «Espere hasta» tampoco pasan ya en la zona", () => {
    const zona = (t: string) => hallazgos(new Map([[join(SRC, "app/operar/decision/Plantado.ts"), t]]));
    expect(zona('R_OBJETIVO_PRECIO: "Espere a",')).not.toEqual([]);
    expect(zona("Espere hasta")).not.toEqual([]);
    expect(zona("venda hoy")).not.toEqual([]);
  });
  it("el legado queda fuera solo con el nombre exacto y en la carpeta de la zona; un archivo parecido o en otra carpeta se marca", () => {
    for (const r of ["app/operar/decision/textos-veredicto.ts"]) expect(hallazgos(en(r)), r).toEqual([]);
    for (const r of ["app/operar/decision/motivos.ts", "app/operar/decision/textos-veredicto.tsx", "app/operar/decision/motivos-nuevos.ts", "app/operar/decision/sub/Plantado.ts", "app/operar/motivos.ts", "app/operar/decisiones/textos-veredicto.ts", "operar/practico/motivos.ts"]) {
      expect(hallazgos(en(r)), r).not.toEqual([]);
    }
  });
});

describe("la excepción del sustantivo «recomendación» de la hoja muerde por ruta (control positivo, árbol en memoria)", () => {
  const RECOMENDACIONES = join(SRC, "app/operar/hoja/RecomendacionesHoja.tsx");
  it("H10-REV MEDIO-4 · los archivos que cablean el plegable a la pantalla ya no tienen la excepción: el sustantivo ahí se marca", () => {
    for (const r of ["app/operar/hoja/HojaDeVida.tsx", "app/operar/hoja/tipos-vista.ts", "app/operar/hoja/vista.ts"]) {
      expect(hallazgos(new Map([[join(SRC, r), "// Las recomendaciones de la IA"]])), r).not.toEqual([]);
    }
  });
  it("en el archivo del plegable solo pasa el sustantivo: el consejo sigue mordiendo", () => {
    expect(hallazgos(new Map([[RECOMENDACIONES, "// Sin recomendaciones todavía. Recomendación de la IA."]]))).toEqual([]);
    expect(hallazgos(new Map([[RECOMENDACIONES, "// Le recomendamos que compre"]])).map((h) => h.split(": ").pop())).toEqual(expect.arrayContaining(["le recomendamos", "compre"]));
  });
  it("el sustantivo en cualquier otro archivo de la zona se marca", () => {
    for (const r of ["app/operar/hoja/OtraHoja.tsx", "app/operar/hoja/recomendaciones/Plantado.tsx", "operar/hoja/otro.ts", "app/operar/Plantado.tsx"]) {
      expect(hallazgos(new Map([[join(SRC, r), "// Nuestra recomendación"]])), r).not.toEqual([]);
    }
  });
});
