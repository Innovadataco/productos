// @vitest-environment jsdom
// INV-SPEC-18 · F4 (ROJO) · el DOM de la sección «Esperado · estimado · no es caja» de /dividendos: `Esperados` (componente de servidor, sin estado ni script) pinta el título (h3),
// las notas, el aviso y la tabla dentro de un <details> CERRADO con su caption y sus th scope="col". Un ERROR muestra su texto y un vacío, el suyo. La sección va ANTES de
// «Proyección de pagos» y con ella presente la pantalla (el total, las tarjetas, la proyección) se pinta igual que sin ella: un esperado no es caja ni cambia ninguna cifra.
// SUPUESTOS DEL CONTRATO (a confirmar en el verde): `Esperados` es un export con nombre de src/app/dividendos/Esperados.tsx, recibe `{ seccion: SeccionEsperadosVista }`, y `Dividendos`
// recibe la sección en la prop aparte `esperados` (la vista `VistaDividendos` no cambia). Los textos se importan de `@/esperados/textos`; la vista de cada fila se arma a mano
// (no pasa por el serializador): este archivo mide solo lo que se PINTA.
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Dividendos } from "@/app/dividendos/Dividendos";
import { aVistaDividendos } from "@/app/dividendos/serializar";
import { PROYECCION_TITULO } from "@/app/dividendos/textos-dividendos";
import * as TEXTOS from "@/esperados/textos";
import { RETENCION_ESTIMADA_NOTA, RETENCION_POR_CONFIRMAR, TITULO_SECCION } from "@/esperados/textos";
import { prohibidasEn } from "../operar/informe/lenguaje";
import { resultadosFicticios } from "./apoyo/panel.ficticio";
import { cargarModulo, fuenteDe, funcionNueva, noEsTexto, textoNuevo } from "./apoyo/esperados.ficticio";

interface EsperadoVista {
  clave: string; especie: string; cuota: string; fechaEx: string; fechaPago: string; acciones: string; bruto: string | null; retencion: string | null; neto: string | null;
  calculado: string; etiquetas: string[]; vencido: boolean;
}
type SeccionEsperadosVista =
  | { tipo: "OK"; filas: EsperadoVista[]; aviso: string | null; vacio: string | null }
  | { tipo: "ERROR"; texto: string };

/** ESPERADOS_COLUMNAS es una lista, no un texto: se lee por nombre como los demás textos nuevos. */
function columnas(): string[] {
  const v = (TEXTOS as unknown as Record<string, unknown>)["ESPERADOS_COLUMNAS"];
  if (!Array.isArray(v)) throw new Error("F4 rojo: «ESPERADOS_COLUMNAS» aún no existe en src/esperados/textos.ts");
  return v as string[];
}
async function cargarEsperados(): Promise<ComponentType<{ seccion: SeccionEsperadosVista }>> {
  return (await cargarModulo<{ Esperados: ComponentType<{ seccion: SeccionEsperadosVista }> }>("app/dividendos/Esperados.tsx", "@/app/dividendos/Esperados")).Esperados;
}

const raiz = (markup: string): HTMLElement => {
  const el = document.createElement("div");
  el.innerHTML = markup;
  return el;
};
const texto = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

const fila = (c: Partial<EsperadoVista> = {}): EsperadoVista => ({
  clave: "k1", especie: "FICT-A", cuota: "1", fechaEx: "10-mar-2028", fechaPago: "14-abr-2028", acciones: "311", bruto: "$ 1.750", retencion: null, neto: "$ 1.750",
  calculado: "CALCULADO-FICT 16-mar-2028", etiquetas: [RETENCION_POR_CONFIRMAR], vencido: false, ...c,
});
/** Tres filas: sin retención: por confirmar, retención estimada y vencida. Perezosa: usa un texto nuevo que aún no existe. */
const filas = (): EsperadoVista[] => [
  fila(),
  fila({ clave: "k2", especie: "FICT-B", fechaPago: "20-may-2028", acciones: "40", bruto: "$ 800", retencion: "$ 64", neto: "$ 736", etiquetas: [RETENCION_ESTIMADA_NOTA] }),
  fila({ clave: "k3", especie: "FICT-C", fechaPago: "17-mar-2028", acciones: "55", bruto: "$ 330", neto: "$ 330", vencido: true, etiquetas: [RETENCION_POR_CONFIRMAR, textoNuevo("ETIQUETA_VENCIDO")] }),
];
const ok = (c: Partial<Extract<SeccionEsperadosVista, { tipo: "OK" }>> = {}): SeccionEsperadosVista => ({ tipo: "OK", filas: filas(), aviso: null, vacio: null, ...c });

async function pintar(seccion: SeccionEsperadosVista): Promise<HTMLElement> {
  const Esperados = await cargarEsperados();
  return raiz(renderToStaticMarkup(createElement(Esperados, { seccion })));
}

describe("controles positivos (la pantalla de hoy, sin la sección)", () => {
  const VISTA = aVistaDividendos(resultadosFicticios("1a"));
  const sin = raiz(renderToStaticMarkup(createElement(Dividendos, { vista: VISTA })));

  it("«Proyección de pagos» sigue con su total y sin ninguna sección de esperados", () => {
    expect(texto(sin.querySelector("#t-proyeccion"))).toBe(PROYECCION_TITULO);
    expect(texto(sin.querySelector(".tarjeta.total .grande"))).toBe(VISTA.proyeccion.total);
    expect(sin.textContent).not.toContain(TITULO_SECCION);
  });

  it("pintar dos veces lo mismo da lo mismo (la comparación de abajo es estable)", () => {
    expect(renderToStaticMarkup(createElement(Dividendos, { vista: VISTA }))).toBe(renderToStaticMarkup(createElement(Dividendos, { vista: VISTA })));
  });

  it("la fila de prueba de este archivo es solo texto", () => {
    expect(noEsTexto({ tipo: "OK", filas: [fila()], aviso: null, vacio: null })).toEqual([]);
  });
});

describe("Esperados · la sección con filas", () => {
  it("el título es un h3 con el texto de TITULO_SECCION, y la nota de «no es caja» y la de las dos cifras están a la vista (fuera del plegable)", async () => {
    const el = await pintar(ok());
    expect(texto(el.querySelector("h3"))).toBe(TITULO_SECCION);
    const notas = texto(el);
    expect(notas).toContain(textoNuevo("NOTA_NO_ES_CAJA"));
    expect(notas).toContain(textoNuevo("NOTA_DOS_CIFRAS"));
    for (const nota of [textoNuevo("NOTA_NO_ES_CAJA"), textoNuevo("NOTA_DOS_CIFRAS")]) {
      const dueno = [...el.querySelectorAll("p, li")].find((p) => texto(p).includes(nota));
      expect(dueno, nota).toBeDefined();
      expect(dueno!.closest("details"), "la nota no puede estar escondida").toBeNull();
    }
  });

  it("la tabla vive dentro de UN <details> cerrado, cuyo resumen es VER_DETALLE_ESPERADOS", async () => {
    const el = await pintar(ok());
    const detalles = el.querySelectorAll("details");
    expect(detalles).toHaveLength(1);
    expect(detalles[0]!.hasAttribute("open")).toBe(false);
    expect(texto(detalles[0]!.querySelector("summary"))).toBe(textoNuevo("VER_DETALLE_ESPERADOS"));
    expect(detalles[0]!.querySelector("table")).not.toBeNull();
    expect(el.querySelectorAll("table")).toHaveLength(1);
  });

  it("la tabla trae su caption (con contenido) y un th scope=\"col\" por cada columna de ESPERADOS_COLUMNAS, en orden", async () => {
    const t = (await pintar(ok())).querySelector("table")!;
    expect(texto(t.querySelector("caption")).length).toBeGreaterThan(0);
    const cabecera = [...t.querySelectorAll("thead th")];
    expect(cabecera.map((c) => c.getAttribute("scope"))).toEqual(cabecera.map(() => "col"));
    expect(cabecera.map((c) => texto(c))).toEqual(columnas());
  });

  it("cada celda de dato (td) lleva `data-label` con el nombre de su columna (a ≤480 px cada fila es una tarjeta, misma tabla), y la de «Valor esperado» trae el valor", async () => {
    const cols = columnas();
    const filasDom = [...(await pintar(ok())).querySelectorAll("tbody tr")];
    filasDom.forEach((tr, i) => {
      const celdas = [...tr.querySelectorAll("td")];
      expect(celdas.length, `fila ${i}`).toBeGreaterThanOrEqual(cols.length - 1);
      for (const td of celdas) expect(cols, `fila ${i}: data-label=«${td.getAttribute("data-label")}»`).toContain(td.getAttribute("data-label"));
      const etiquetas = celdas.map((td) => td.getAttribute("data-label"));
      expect(new Set(etiquetas).size, "sin etiquetas repetidas").toBe(etiquetas.length);
      const valor = celdas.find((td) => td.getAttribute("data-label") === "Valor esperado");
      expect(valor, `fila ${i}: falta la celda «Valor esperado»`).toBeDefined();
      expect(texto(valor)).toContain(filas()[i]!.neto!);
    });
  });

  it("«puede cambiar hasta la fecha ex» es una línea de texto bajo las acciones, NO un chip redondeado: ni él ni sus contenedores llevan una clase de chip", async () => {
    const aviso = textoNuevo("ACCIONES_PUEDEN_CAMBIAR");
    const el = await pintar(ok({ filas: [fila({ acciones: `311 ${aviso}` })] }));
    const dueno = [...el.querySelectorAll("*")].filter((x) => (x.textContent ?? "").includes(aviso)).at(-1);
    expect(dueno, "el aviso no se pinta").toBeDefined();
    for (let n: Element | null = dueno!; n !== null && n.tagName !== "TABLE"; n = n.parentElement) {
      expect(n.getAttribute("class") ?? "", `<${n.tagName.toLowerCase()}> no puede ser un chip`).not.toMatch(/chip/i);
    }
  });

  it("la caja de la tabla se alcanza con el teclado y tiene nombre (como las demás tablas de /dividendos)", async () => {
    const caja = (await pintar(ok())).querySelector("table")!.closest("[role=region]");
    expect(caja).not.toBeNull();
    expect(caja!.getAttribute("tabindex")).toBe("0");
    expect((caja!.getAttribute("aria-label") ?? "").length).toBeGreaterThan(0);
  });

  it("cada esperado es una fila: su especie, su fecha de pago, sus acciones, su valor, sus etiquetas y cuándo se calculó", async () => {
    const filasDom = [...(await pintar(ok())).querySelectorAll("tbody tr")];
    expect(filasDom).toHaveLength(filas().length);
    filasDom.forEach((tr, i) => {
      const f = filas()[i]!;
      const t = texto(tr);
      for (const dato of [f.especie, f.fechaPago, f.acciones, f.neto ?? f.bruto ?? "", f.calculado, ...f.etiquetas]) expect(t, `fila ${i}: ${dato}`).toContain(dato);
    });
  });

  it("una fila con sin retención: por confirmar NO usa la palabra «neto»; una con retención estimada sí puede decir de dónde sale", async () => {
    const filasDom = [...(await pintar(ok())).querySelectorAll("tbody tr")];
    expect(texto(filasDom[0]!)).toContain(RETENCION_POR_CONFIRMAR);
    expect(texto(filasDom[0]!)).not.toMatch(/neto/i);
    expect(texto(filasDom[2]!)).not.toMatch(/neto/i);
    expect(texto(filasDom[1]!)).toContain(RETENCION_ESTIMADA_NOTA);
  });

  it("lo vencido lo dice con su etiqueta", async () => {
    const filasDom = [...(await pintar(ok())).querySelectorAll("tbody tr")];
    expect(texto(filasDom[2]!)).toContain(textoNuevo("ETIQUETA_VENCIDO"));
    expect(texto(filasDom[0]!)).not.toContain(textoNuevo("ETIQUETA_VENCIDO"));
  });

  it("el aviso (descartes y por revisar) se pinta como una nota a la vista, fuera del plegable; sin aviso no hay nota de aviso", async () => {
    const aviso = `${funcionNueva<[number]>("avisoDescartados")(2)} ${funcionNueva<[number]>("avisoPorRevisar")(1)}`;
    const con = await pintar(ok({ aviso }));
    const nota = [...con.querySelectorAll("p")].find((p) => texto(p).includes(aviso));
    expect(nota).toBeDefined();
    expect(nota!.closest("details")).toBeNull();
    const sin = await pintar(ok());
    expect(texto(sin)).not.toContain(funcionNueva<[number]>("avisoDescartados")(2));
  });

  it("no hay cifra grande: ningún elemento de tarjeta, total o «grande» (esto no es caja ni un total)", async () => {
    const el = await pintar(ok());
    expect(el.querySelector(".tarjeta, .total, .grande, [data-cifra]")).toBeNull();
  });

  it("servidor puro: ni script, ni botón, ni formulario, ni campo, ni enlace con «javascript:»", async () => {
    const html = renderToStaticMarkup(createElement(await cargarEsperados(), { seccion: ok({ aviso: "aviso" }) }));
    expect(html).not.toMatch(/<script|<button|<form|<input|javascript:|onclick=/i);
  });

  it("todo es texto de React: el HTML en un texto no se interpreta (una especie con <img> no crea un <img>)", async () => {
    const el = await pintar({ tipo: "OK", filas: [fila({ especie: '<img src=x onerror="alert(1)">', etiquetas: ["<b>negrita</b>"] })], aviso: null, vacio: null });
    expect(el.querySelector("img, b, script")).toBeNull();
    expect(texto(el)).toContain('<img src=x onerror="alert(1)">');
  });

  it("ningún texto pintado da consejo ni juicio (el detector de /operar)", async () => {
    expect(prohibidasEn(texto(await pintar(ok({ aviso: funcionNueva<[number]>("avisoDescartados")(2) }))))).toEqual([]);
  });

  it("sin la palabra de frescura diaria ni nombres de comandos en lo pintado", async () => {
    const t = texto(await pintar(ok({ aviso: funcionNueva<[number]>("avisoPorRevisar")(2) })));
    expect(t).not.toMatch(/cada d[ií]a|diari[oa]|se actualiza solo|en tiempo real|recalcular-esperados|\bCLI\b|launchd|cargar/i);
  });
});

describe("Esperados · vacío y error", () => {
  it("sin filas: el título, la nota de «no es caja» y el texto de ESPERADOS_VACIO; ni tabla ni plegable", async () => {
    const el = await pintar({ tipo: "OK", filas: [], aviso: null, vacio: textoNuevo("ESPERADOS_VACIO") });
    expect(texto(el.querySelector("h3"))).toBe(TITULO_SECCION);
    expect(texto(el)).toContain(textoNuevo("ESPERADOS_VACIO"));
    expect(el.querySelector("table, details")).toBeNull();
  });

  it("sin filas pero con aviso: se ven los dos", async () => {
    const aviso = funcionNueva<[number]>("avisoDescartados")(1);
    const el = await pintar({ tipo: "OK", filas: [], aviso, vacio: textoNuevo("ESPERADOS_VACIO") });
    expect(texto(el)).toContain(aviso);
    expect(texto(el)).toContain(textoNuevo("ESPERADOS_VACIO"));
  });

  it("un ERROR muestra su texto y ninguna tabla; el título se queda", async () => {
    const el = await pintar({ tipo: "ERROR", texto: textoNuevo("ESPERADOS_ERROR") });
    expect(texto(el)).toContain(textoNuevo("ESPERADOS_ERROR"));
    expect(texto(el.querySelector("h3"))).toBe(TITULO_SECCION);
    expect(el.querySelector("table, details")).toBeNull();
  });

  it("un ERROR muestra exactamente el texto que recibe (la sección no inventa otro)", async () => {
    const el = await pintar({ tipo: "ERROR", texto: "texto de error de prueba" });
    expect(texto(el)).toContain("texto de error de prueba");
  });
});

describe("Dividendos · con la sección presente", () => {
  const VISTA = aVistaDividendos(resultadosFicticios("1a"));
  const con = (seccion: SeccionEsperadosVista = ok()) => raiz(renderToStaticMarkup(createElement(Dividendos as ComponentType<Record<string, unknown>>, { vista: VISTA, esperados: seccion })));
  const sin = () => raiz(renderToStaticMarkup(createElement(Dividendos, { vista: VISTA })));

  /** La pantalla con la sección de esperados retirada: lo que queda debe ser la pantalla de siempre. */
  function sinLaSeccion(el: HTMLElement): HTMLElement {
    const titulo = [...el.querySelectorAll("h3")].find((h) => texto(h) === TITULO_SECCION);
    if (titulo === undefined) throw new Error("F4 rojo: la pantalla no pinta la sección de esperados (h3 con TITULO_SECCION)");
    const bloque = titulo.closest("section");
    if (bloque === null) throw new Error("la sección de esperados debe ir en su propio <section class=\"bloque\">");
    bloque.remove();
    return el;
  }

  it("pinta el título de la sección y, en su <section>, una h2 propia para lectores de pantalla", () => {
    const el = con();
    const titulo = [...el.querySelectorAll("h3")].find((h) => texto(h) === TITULO_SECCION);
    expect(titulo).toBeDefined();
    const bloque = titulo!.closest("section")!;
    expect(bloque.getAttribute("aria-labelledby")).toBeTruthy();
    expect(bloque.querySelector(`#${bloque.getAttribute("aria-labelledby")}`)).not.toBeNull();
  });

  it("va ANTES de «Proyección de pagos»", () => {
    const html = con().innerHTML;
    expect(html.indexOf(TITULO_SECCION)).toBeGreaterThan(-1);
    expect(html.indexOf(TITULO_SECCION)).toBeLessThan(html.indexOf(`>${PROYECCION_TITULO}</h3>`));
  });

  it("quitada la sección, el resto de la pantalla es idéntico al de siempre (cifras, tarjetas, diales, Yahoo y proyección)", () => {
    expect(sinLaSeccion(con()).innerHTML).toBe(sin().innerHTML);
  });

  it("con un ERROR o sin filas pasa lo mismo: el resto de la pantalla no cambia", () => {
    expect(sinLaSeccion(con({ tipo: "ERROR", texto: textoNuevo("ESPERADOS_ERROR") })).innerHTML).toBe(sin().innerHTML);
    expect(sinLaSeccion(con({ tipo: "OK", filas: [], aviso: null, vacio: textoNuevo("ESPERADOS_VACIO") })).innerHTML).toBe(sin().innerHTML);
  });

  it("el total proyectado, bruto y la sección de la proyección se pintan igual con y sin esperados", () => {
    const total = (e: HTMLElement) => texto(e.querySelector(".tarjeta.total"));
    const proyeccion = (e: HTMLElement) => e.querySelector("section[aria-labelledby=t-proyeccion]")!.outerHTML;
    const conEl = con();
    expect(total(conEl)).toBe(total(sin()));
    expect(proyeccion(conEl)).toBe(proyeccion(sin()));
    expect(texto(conEl.querySelector(".tarjeta.total .grande"))).toBe(VISTA.proyeccion.total);
  });

  it("sin la prop de esperados, la pantalla es la de siempre (no se pinta ninguna sección vacía a medias)", () => {
    expect(sin().textContent).not.toContain(TITULO_SECCION);
  });

  it("el único <details> nuevo nace cerrado: ninguno de la pantalla queda abierto", () => {
    for (const d of con().querySelectorAll("details")) expect(d.hasAttribute("open")).toBe(false);
  });

  it("todo lo pintado pasa el detector de lenguaje de consejo", () => {
    expect(prohibidasEn(texto(con(ok({ aviso: funcionNueva<[number]>("avisoDescartados")(2) }))))).toEqual([]);
  });
});

describe("la conexión de la página y del componente", () => {
  const pagina = () => fuenteDe("app/dividendos/page.tsx");

  it("page.tsx lee los esperados con `datosEsperados` DESPUÉS de exigir al dueño y se los pasa a Dividendos en su propia prop", () => {
    const f = pagina();
    expect(f).toMatch(/datosEsperados\s*\(/);
    expect(f.search(/await\s+exigirDueno\s*\(\s*\)/)).toBeLessThan(f.search(/datosEsperados\s*\(/));
    expect(f).toMatch(/<Dividendos\b[^>]*\besperados=/);
  });

  it("control: la página sigue exigiendo al dueño antes de leer el panel (no se cambió)", () => {
    const f = pagina();
    expect(f.search(/await\s+exigirDueno\s*\(\s*\)/)).toBeGreaterThanOrEqual(0);
    expect(f.search(/await\s+exigirDueno\s*\(\s*\)/)).toBeLessThan(f.search(/datosDividendos\s*\(/));
  });

  it("Esperados.tsx no toca la base, no es de cliente y usa el <Detalle> de las demás tablas", () => {
    const f = fuenteDe("app/dividendos/Esperados.tsx");
    expect(f).not.toMatch(/@prisma\/client|@\/lib\/db|PrismaClient|\bdb\.|"use client"|'use client'/);
    expect(f).toMatch(/Detalle/);
    expect(f).toMatch(/TITULO_SECCION/);
  });
});
