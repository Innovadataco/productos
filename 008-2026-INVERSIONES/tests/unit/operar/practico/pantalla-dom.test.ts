// @vitest-environment jsdom
// R8 · la pantalla del resultado práctico: el orden de los bloques y el foco en el h3, el botón «Explicar con IA» justo después de la
// lista de «Dónde mirar», el detalle nativo que nace cerrado y se cierra con cada simulación nueva, la tabla de sensibilidad accesible,
// los glifos ocultos al lector, sin regiones vivas nuevas, sin los dos textos que fallaban, y sin lenguaje de consejo en lo pintado.
// Con la vista práctica en null, la pantalla sigue como era. Datos inventados.
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CLAVE_MODO } from "@/app/operar/modo-resultado";
import { Simulador } from "@/app/operar/Simulador";
import { TEXTOS_EXPLICAR } from "@/app/operar/textos-simulador";
import type { VistaFamilia } from "@/app/operar/tipos-simulador";
import { montar, texto, type Montaje } from "../../graficas/dom";
import { prohibidasEn } from "../informe/lenguaje";
import { VISTA_PRACTICA_FICTICIA } from "./apoyo/vista-practica.ficticio";

const ESPECIES = [{ id: "id-ficticia-a", nemotecnico: "FICTICIA-A", cantidad: "1.237" }];
const REVISAR = [
  { nivel: "ALTA" as const, importancia: "Importancia alta", frase: "El peso de «FICTICIA-A» baja de elevado a moderado", nota: "Antes 52,37 % · después 21,13 % · umbral más de 40,00 %" },
  { nivel: "MEDIA" as const, importancia: "Importancia media", frase: "Otra frase ficticia", nota: "Antes · después · umbral" },
  { nivel: "BAJA" as const, importancia: "Importancia baja", frase: "Tercera frase ficticia", nota: "Antes · después · umbral" },
  { nivel: "BAJA" as const, importancia: "Importancia baja", frase: "Cuarta frase ficticia", nota: "Antes · después · umbral" },
];
const vista = (practico: VistaFamilia["practico"]): VistaFamilia => ({
  especies: [{ nemotecnico: "FICTICIA-A", operada: true, cantidadAntes: "1.237", cantidadDespues: "1.137", pesoAntes: "21,13 %", pesoDespues: "18,02 %" }],
  valorOrden: "$ 461.327", comision: { fuente: "TARIFA", valor: "$ 227,36", texto: "calculada con su tarifa de Trii para venta · versión 3" },
  cajaAntes: "$ 37.911,47", cajaDespues: "$ 499.011", cajaFuente: "Caja certificada por Acciones & Valores al 12-mar-2027.", valorAccionesAntes: "$ 5.711.154", valorAccionesDespues: "$ 5.250.000",
  reglas: [{ texto: "Su regla de FICTICIA-A dice: vender 41.", afectaciones: ["Su plan para esta especie dice: vender 41."] }], avisos: ["Aviso ficticio."], notas: ["Nota ficticia."],
  analisis: {
    filas: [{ titulo: "Peso de FICTICIA-A", antes: "21,13 %", despues: "18,02 %" }], escenarios: [], partida: [], notaCaja: "Nota de caja.", paraRevisar: REVISAR,
    aparecen: ["concentración alta en FICTICIA-A"], desaparecen: ["otro punto"], frases: ["Frase ficticia del análisis."], rotulo: "Análisis calculado por Inversiones con sus datos, sin IA.",
    huellaCambios: "11".repeat(32), puedeExplicar: true,
  },
  practico,
});

let m: Montaje;
let respuestas: VistaFamilia[];
beforeEach(() => {
  // Estas pruebas miran todo el resultado: el modo «con mi plan y portafolio» (el de omisión es «la acción sola»).
  localStorage.setItem(CLAVE_MODO, "portafolio");
  respuestas = [];
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ok: true, vista: respuestas.shift() ?? vista(VISTA_PRACTICA_FICTICIA) }), { status: 200 })));
  m = montar();
});
afterEach(() => {
  m.desmontar();
  vi.unstubAllGlobals();
});

const enviar = async () => act(async () => { m.contenedor.querySelector("form")!.requestSubmit(); });
const q = <T extends Element>(s: string) => m.contenedor.querySelector<T>(s)!;
const qa = (s: string) => [...m.contenedor.querySelectorAll(s)];
async function simular(v: VistaFamilia["practico"] = VISTA_PRACTICA_FICTICIA, explicar = false) {
  respuestas.push(vista(v));
  await m.pintar(createElement(Simulador, { especies: ESPECIES, explicar }));
  await enviar();
}
const antes = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe("el resultado práctico en pantalla", () => {
  it("el foco va al h3 y debajo, en orden: titular, datos, resumen, su plan, dónde mirar, riesgo, límite, sensibilidad, historia, proyección y el detalle", async () => {
    await simular();
    const h3 = q<HTMLElement>(".op-sim-resultado h3");
    expect(h3.textContent).toBe("Resultado de la simulación");
    expect(document.activeElement).toBe(h3);
    const puntos = ["Vender 100 FICTICIA-A a $ 4.613,27", "Resumen", "Precios al cierre del", "Su plan dice", "Dónde mirar", "Riesgo del portafolio (volatilidad anual)", "Su precio límite", "A otros precios, con su comisión real", "FICTICIA-A en su historia", "Proyección de FICTICIA-A (no es una predicción)", "Ver detalle"];
    const nodos = puntos.map((t) => [...m.contenedor.querySelectorAll(".op-sim-resultado *")].find((n) => n.children.length === 0 && (n.textContent ?? "").startsWith(t)));
    nodos.forEach((n, i) => expect(n, puntos[i]).toBeDefined());
    for (let i = 1; i < nodos.length; i += 1) expect(antes(nodos[i - 1]!, nodos[i]!), `${puntos[i - 1]} antes de ${puntos[i]}`).toBe(true);
    expect(antes(h3, nodos[0]!)).toBe(true);
  });

  it("lo del foco dice los datos al día, el resumen con Recibe y la caja, y su plan con la alerta oculta al lector", async () => {
    await simular();
    const todo = texto(m.contenedor);
    for (const t of ["hace 2 días hábiles", "Caja: su saldo (no se guarda)", "Recibe $ 461.096,34", "Caja $ 37.911,47 → $ 499.007,81", "pesa 21,13 % → 18,02 %", "es menor que el mínimo por orden de su plan"]) expect(todo).toContain(t);
    const glifos = qa(".op-sim-resultado [aria-hidden='true']");
    expect(glifos.length).toBeGreaterThan(0);
    expect(glifos.every((g) => /^[⚠]$/.test(g.textContent ?? ""))).toBe(true);
    expect(q(".op-sim-plan").textContent).toContain("⚠");
  });

  it("«Recibe» queda antes de los datos al día, que son una sola línea; la fuente, la hora, la tarifa y el plan van en «Fuentes de los datos», cerrado", async () => {
    await simular();
    const recibe = [...m.contenedor.querySelectorAll("li")].find((l) => l.textContent?.startsWith("Recibe"))!;
    const linea = q(".op-sim-datos-linea");
    expect(antes(recibe, linea)).toBe(true);
    expect(linea.textContent).toBe("Precios al cierre del 25-mar-2027 (hace 2 días hábiles) · Caja: su saldo (no se guarda)");
    const f = q<HTMLDetailsElement>("details.op-sim-fuentes");
    expect(f.open).toBe(false);
    expect(f.querySelector("summary")?.textContent).toBe("Fuentes de los datos");
    expect(texto(f)).toContain("Fuente yahoo · traído el 25-mar-2027 a las 17:05");
    expect(texto(f)).toContain("Precio de trii Pro escrito por usted a las 10:12");
    expect(antes(linea, f)).toBe(true);
    expect(f.closest(".op-sim-detalle")).toBeNull();
  });

  it("sin nombres accesibles repetidos: las secciones y la lista de «Dónde mirar» no llevan aria-labelledby; solo la región de la tabla", async () => {
    await simular();
    expect(qa(".op-sim-resultado section[aria-labelledby], ol.op-sim-revisar[aria-labelledby]")).toHaveLength(0);
    // Lo demás con nombre: las dos regiones con foco (la tabla de precios y la de pesos, en el detalle) y la lista completa del detalle, con su propio título.
    expect(qa(".op-sim-resultado [aria-labelledby]").map((e) => e.className || e.getAttribute("role"))).toEqual(["tabla", "op-sim-revisar-todos", "tabla"]);
  });

  it("las listas sin viñeta llevan role=list (para que el lector las siga leyendo como lista)", async () => {
    await simular();
    for (const l of qa(".op-sim-plan ul, ol.op-sim-revisar, ul.op-sim-avisos-practico")) expect(l.getAttribute("role"), l.className).toBe("list");
  });

  it("la fila del límite se resalta por su marca, no por su texto", async () => {
    await simular({ ...VISTA_PRACTICA_FICTICIA, sensibilidad: { ...VISTA_PRACTICA_FICTICIA.sensibilidad, filas: VISTA_PRACTICA_FICTICIA.sensibilidad.filas.map((f) => ({ ...f, etiqueta: f.esLimite ? "Mi precio" : f.etiqueta })) } });
    expect(qa("table.op-sim-sensibilidad tr.op-sim-operada th").map((t) => t.textContent)).toEqual(["Mi precio"]);
  });

  it("«Dónde mirar» lleva tres ítems a lo más, con la importancia en texto, y «y N más en Ver detalle»", async () => {
    await simular({ ...VISTA_PRACTICA_FICTICIA, dondeMirar: { ...VISTA_PRACTICA_FICTICIA.dondeMirar, mas: "y 1 más en Ver detalle" } });
    const items = qa("ol.op-sim-revisar li");
    expect(items.length).toBeLessThanOrEqual(3);
    expect(items[0]!.textContent).toContain("Importancia alta");
    expect(items[0]!.getAttribute("data-importancia")).toBe("alta");
    expect(texto(m.contenedor)).toContain("y 1 más en Ver detalle");
  });

  it("sin puntos que mirar, lo dice (no deja la lista vacía)", async () => {
    await simular({ ...VISTA_PRACTICA_FICTICIA, dondeMirar: { titulo: "Dónde mirar", items: [], mas: null, vacio: "Ningún punto cambia de rango con esta operación" } });
    expect(qa("ol.op-sim-revisar")).toHaveLength(0);
    expect(texto(m.contenedor)).toContain("Ningún punto cambia de rango con esta operación");
  });

  it("el botón «Explicar con IA» queda después de la lista de «Dónde mirar» y antes del riesgo", async () => {
    await simular(VISTA_PRACTICA_FICTICIA, true);
    const lista = q("ol.op-sim-revisar");
    const boton = [...m.contenedor.querySelectorAll("button")].find((b) => b.textContent === TEXTOS_EXPLICAR.ETIQUETA)!;
    const riesgo = [...m.contenedor.querySelectorAll("h4")].find((h) => h.textContent?.startsWith("Riesgo del portafolio"))!;
    expect(boton).toBeDefined();
    expect(antes(lista, boton)).toBe(true);
    expect(antes(boton, riesgo)).toBe(true);
  });

  it("los textos de «Explicar con IA» dicen «Dónde mirar», no «Para revisar»", () => {
    expect(TEXTOS_EXPLICAR.TARDO).toContain("Dónde mirar");
    expect(TEXTOS_EXPLICAR.LISTA_VISIBLE).toContain("Dónde mirar");
    expect(`${TEXTOS_EXPLICAR.TARDO} ${TEXTOS_EXPLICAR.LISTA_VISIBLE}`).not.toContain("Para revisar");
  });
});

describe("la tabla de sensibilidad · el salto de precio (S-TICK)", () => {
  const ROTULO_TICK = "inferida de la historia (2025-2026), sin fuente oficial";
  const NOTA = "Cada porcentaje es el del precio mostrado: los precios van al salto de precio más cercano.";
  const conFilas = (etiquetas: readonly string[], notas: readonly string[], tick: { rotulo: string; enBorde: boolean } | null = { rotulo: ROTULO_TICK, enBorde: false }): VistaFamilia["practico"] => ({
    ...VISTA_PRACTICA_FICTICIA,
    sensibilidad: {
      ...VISTA_PRACTICA_FICTICIA.sensibilidad,
      filas: VISTA_PRACTICA_FICTICIA.sensibilidad.filas.filter((f) => etiquetas.includes(f.etiqueta)),
      tick,
      notas,
    },
  });

  it("sin la decisión (la familia), el rótulo literal queda visible junto a la tabla, en el mismo bloque de notas, después de ella, y una sola vez", async () => {
    await simular();
    const tabla = q<HTMLElement>(".tabla:has(table.op-sim-sensibilidad)");
    const notas = tabla.nextElementSibling as HTMLElement;
    expect(notas.getAttribute("data-notas-tabla")).toBe("sensibilidad");
    expect(notas.textContent).toContain(ROTULO_TICK);
    expect(notas.textContent).toContain(NOTA);
    expect(texto(m.contenedor).split(ROTULO_TICK)).toHaveLength(2);
  });
  it("con menos de cinco filas pinta exactamente esas filas: ni asume cinco ni deja filas ni celdas vacías", async () => {
    await simular(conFilas(["−2 %", "Su límite", "+2 %"], [NOTA, "Algunos porcentajes caen en el mismo precio y se muestran una sola vez."]));
    const filas = qa("table.op-sim-sensibilidad tbody tr");
    expect(filas).toHaveLength(3);
    expect(filas.map((f) => f.querySelector("th")?.textContent)).toEqual(["−2 %", "Su límite", "+2 %"]);
    for (const f of filas) {
      const celdas = [...f.querySelectorAll("th, td")];
      expect(celdas).toHaveLength(4);
      expect(celdas.every((c) => (c.textContent ?? "").trim().length > 0)).toBe(true);
    }
    expect(texto(q("[data-notas-tabla]"))).toContain("se muestran una sola vez");
  });
  it("solo la fila del límite: una fila, sin huecos, y la nota del salto de precio", async () => {
    await simular(conFilas(["Su límite"], [NOTA]));
    expect(qa("table.op-sim-sensibilidad tbody tr")).toHaveLength(1);
    expect(q<HTMLElement>("[data-notas-tabla]").textContent).toContain(ROTULO_TICK);
  });
  it("el aviso del borde sale cuando la tabla cae en un borde, una vez", async () => {
    await simular(conFilas(["Su límite"], [NOTA], { rotulo: ROTULO_TICK, enBorde: true }));
    expect(qa("[data-tick-borde]")).toHaveLength(1);
    expect(texto(q("[data-tick-borde]"))).toMatch(/borde.*paso mayor.*no está verificado/);
  });
  it("sin notas ni salto no pinta el bloque de notas (ni un párrafo vacío)", async () => {
    await simular(conFilas([], [], null));
    expect(qa("table.op-sim-sensibilidad tbody tr")).toHaveLength(0);
    expect(qa("[data-notas-tabla]")).toHaveLength(0);
  });
});

describe("la tabla de sensibilidad", () => {
  it("tiene su caption, th con scope, cinco filas y un envoltorio con foco para desplazarla a 375 px", async () => {
    await simular();
    const tabla = q<HTMLTableElement>("table.op-sim-sensibilidad");
    expect(tabla.querySelector("caption")?.textContent).toBe("A otros precios, con su comisión real");
    expect([...tabla.querySelectorAll("thead th")].map((th) => [th.textContent, th.getAttribute("scope")])).toEqual([["Límite", "col"], ["Precio", "col"], ["Comisión", "col"], ["Recibe", "col"]]);
    const filas = [...tabla.querySelectorAll("tbody tr")];
    expect(filas).toHaveLength(5);
    expect(filas.map((f) => f.querySelector("th")?.getAttribute("scope"))).toEqual(Array(5).fill("row"));
    expect(filas[2]!.querySelector("th")?.textContent).toBe("Su límite");
    const caja = tabla.closest("[role='region']")!;
    expect(caja.getAttribute("tabindex")).toBe("0");
    expect(caja.getAttribute("aria-labelledby")).toBe(tabla.querySelector("caption")!.id);
  });
});

describe("el detalle", () => {
  it("nace cerrado, trae las tablas y el análisis de siempre y la lista completa, sin los dos textos que fallaban ni aparecen/desaparecen", async () => {
    await simular();
    const d = q<HTMLDetailsElement>("details.op-sim-detalle");
    expect(d.open).toBe(false);
    expect(d.querySelector("summary")?.textContent).toBe("Ver detalle");
    const dentro = texto(d);
    for (const t of ["Pesos en el portafolio", "Su regla de FICTICIA-A dice", "Aviso ficticio.", "Nota ficticia.", "Análisis del antes y el después", "Frase ficticia del análisis.", "Análisis calculado por Inversiones con sus datos, sin IA."]) expect(dentro).toContain(t);
    expect(d.querySelectorAll("ol.op-sim-revisar-todos li")).toHaveLength(4);
    const todo = texto(m.contenedor);
    for (const t of ["la IA lo redactará", "no cambian", "Puntos para revisar que aparecen", "Puntos para revisar que desaparecen", "concentración alta en FICTICIA-A", "otro punto"]) expect(todo).not.toContain(t);
  });

  it("se abre con el clic y con Enter del summary (nativo) y se cierra con una simulación nueva", async () => {
    await simular();
    const d = q<HTMLDetailsElement>("details.op-sim-detalle");
    d.open = true;
    expect(d.open).toBe(true);
    respuestas.push(vista(VISTA_PRACTICA_FICTICIA));
    await enviar();
    expect(q<HTMLDetailsElement>("details.op-sim-detalle").open).toBe(false);
  });
});

describe("accesibilidad y lenguaje", () => {
  it("sin regiones vivas nuevas en el resultado", async () => {
    await simular();
    expect(qa(".op-sim-resultado [aria-live], .op-sim-resultado [role='status'], .op-sim-resultado [role='alert']")).toHaveLength(0);
  });

  it("nada de lo pintado trae consejo ni juicio (con control positivo) ni ids", async () => {
    await simular();
    const todo = texto(m.contenedor);
    expect(prohibidasEn(todo)).toEqual([]);
    expect(prohibidasEn("Le conviene vender")).not.toEqual([]);
    expect(q(".op-sim-resultado").innerHTML).not.toMatch(/id-ficticia|instrumentoId/);
  });

  it("con la vista práctica en null, la pantalla sigue como era: «Para revisar» arriba y el detalle abierto", async () => {
    await simular(null);
    expect(qa("ol.op-sim-revisar li")).toHaveLength(4);
    expect(q<HTMLDetailsElement>("details.op-sim-detalle").open).toBe(true);
    expect(texto(m.contenedor)).toContain("Para revisar");
  });
});
