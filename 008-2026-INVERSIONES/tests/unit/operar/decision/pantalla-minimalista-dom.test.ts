// @vitest-environment jsdom
// D-039 fase 1 · el resultado completo del simulador del DUEÑO (Simulador → encabezado + Decision): las líneas del boceto v2 a la vista, el cálculo y la
// punta en <details> cerrados, y NADA de lo de la familia (ni tabla de ±2 %, ni resumen, ni selector de modo, ni plan). El rótulo del salto de precio y el aviso
// del borde salen UNA sola vez. La familia (sin `decision`) sigue con su pantalla de siempre (rótulo, aviso y notas de la tabla). Datos inventados (FICTICIA-*, 2027).
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { aVistaDecision } from "@/app/operar/decision/vista";
import { Simulador } from "@/app/operar/Simulador";
import type { VistaFamilia, VistaSimulacion } from "@/app/operar/tipos-simulador";
import { calcularTodo } from "@/operar/decision/calcular";
import { montar, texto, type Montaje } from "../../graficas/dom";
import { vistaDuenoFicticia } from "../apoyo/guardada.ficticio";
import { VISTA_PRACTICA_FICTICIA } from "../practico/apoyo/vista-practica.ficticio";
import { compra, D, entradaCalcular, venta } from "./apoyo/calculos.ficticio";
import { controlPositivoDelToken, textoConBordes, tokensDelVeredictoViejo } from "./apoyo/veredicto-viejo";
import { vistaDe } from "./apoyo/senales-del-motor.ficticio";

const ESPECIES = [{ id: "id-ficticia-a", nemotecnico: "FICTICIA-A", cantidad: "1.237" }];
const ROTULO_TICK = "inferida de la historia (2025-2026), sin fuente oficial";
const AVISO_BORDE = "Un precio cae en un borde de la tabla del salto de precio (5.000 o 10.000) o pasa de $ 100.000: se usó el paso mayor, que no está verificado.";
const contar = (todo: string, parte: string): number => todo.split(parte).length - 1;

type Practico = NonNullable<VistaFamilia["practico"]>;
const practicoCon = (tick: { rotulo: string; enBorde: boolean } | null, notas: readonly string[] = VISTA_PRACTICA_FICTICIA.sensibilidad.notas): Practico => ({
  ...VISTA_PRACTICA_FICTICIA,
  sensibilidad: { ...VISTA_PRACTICA_FICTICIA.sensibilidad, tick, notas },
});
const TICK = (enBorde: boolean) => ({ rotulo: ROTULO_TICK, enBorde });

const vista = (practico: Practico | null): VistaFamilia => ({
  especies: [{ nemotecnico: "FICTICIA-A", operada: true, cantidadAntes: "1.237", cantidadDespues: "1.137", pesoAntes: "21,13 %", pesoDespues: "18,02 %" }],
  valorOrden: "$ 461.327", comision: { fuente: "TARIFA", valor: "$ 227,36", texto: "calculada con su tarifa de Trii para venta · versión 3" },
  cajaAntes: "$ 37.911,47", cajaDespues: "$ 499.011", cajaFuente: "Caja certificada.", valorAccionesAntes: "$ 5.711.154", valorAccionesDespues: "$ 5.250.000",
  reglas: [], avisos: [], notas: [],
  analisis: { filas: [], escenarios: [], partida: [], notaCaja: "Nota.", paraRevisar: [], aparecen: [], desaparecen: [], frases: [], rotulo: "Rótulo.", huellaCambios: "11".repeat(32), puedeExplicar: false },
  practico,
});

let m: Montaje;
let cuerpo: VistaSimulacion;
beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ok: true, vista: cuerpo }), { status: 200 })));
  m = montar();
});
afterEach(() => {
  m.desmontar();
  vi.unstubAllGlobals();
});

async function simular(v: VistaSimulacion): Promise<void> {
  cuerpo = v;
  await m.pintar(createElement(Simulador, { especies: ESPECIES }));
  await act(async () => { m.contenedor.querySelector("form")!.requestSubmit(); });
}
const resultado = () => m.contenedor.querySelector<HTMLElement>(".op-sim-resultado")!;
const q = <T extends Element>(s: string) => m.contenedor.querySelector<T>(s)!;
const qa = (s: string) => [...m.contenedor.querySelectorAll(s)];
const decisionDe = (r = compra()) => vistaDe(r);
/** Lo que se ve sin abrir nada: el texto sin el contenido de <details> cerrados (su <summary> sí) ni nada con `hidden`. */
function visible(el: Element): string {
  if (el.hasAttribute("hidden")) return "";
  if (el.tagName === "DETAILS" && !(el as HTMLDetailsElement).open) return texto(el.querySelector("summary"));
  return el.children.length === 0 ? (el.textContent ?? "") : [...el.childNodes].map((n) => (n.nodeType === 1 ? visible(n as Element) : (n.textContent ?? ""))).join(" ");
}

describe("la pantalla del dueño · VistaDueno real", () => {
  it("con las claves de VistaDueno y nada más: sin tabla, sin detalle, sin dl, sin «Caja» ni «Peso», sin resultado práctico; no lanza", async () => {
    await simular(vistaDuenoFicticia(decisionDe()));
    const r = resultado();
    expect(qa(".op-sim-detalle, dl, table, [data-resultado-practico]")).toHaveLength(0);
    expect(r.textContent).not.toMatch(/Caja|Peso/);
    expect(qa("[data-cifra]").length).toBeGreaterThan(0);
  });
});

describe("la pantalla del dueño · V1 · sin el veredicto viejo en ninguna parte", () => {
  it("ningún token suelto (SÍ, SI, NO, ESPERAR, SIN VEREDICTO) en TODO el resultado del dueño: encabezado, zona y detalle plegado, en compra y en venta", async () => {
    controlPositivoDelToken(expect as never);
    for (const d of [decisionDe(), decisionDe(venta("1000")), decisionDe(venta("61250"))]) {
      await simular(vistaDuenoFicticia(d));
      const todo = textoConBordes(resultado());
      expect(todo.length).toBeGreaterThan(100);
      expect(todo).toMatch(/Paga|Recibe/);
      expect(tokensDelVeredictoViejo(todo), todo).toEqual([]);
    }
  });
});

describe("la pantalla del dueño · a la vista sin abrir nada", () => {
  it("las líneas de la COMPRA y nada del resultado práctico de la familia, ni a la vista ni plegado", async () => {
    await simular(vistaDuenoFicticia(decisionDe()));
    const v = visible(resultado()).replace(/\s+/g, " ");
    expect(v).toMatch(/Paga \$ 48\./);
    expect(v).toMatch(/Para no perder: vender sobre/);
    expect(v).toMatch(/Con la historia: .* en 3 meses/);
    for (const no of ["Opinión de la IA", "SÍ", "Plazo mínimo", "no venda antes de", "Su plan dice", "Dónde mirar", "Su precio límite", "A otros precios", "Resumen"]) expect(v, no).not.toContain(no);
    expect(qa(".op-sim-resultado table")).toHaveLength(0);
    for (const sel of [".op-sim-modo", ".op-sim-plan", "[data-plegado='tabla']", "[data-plegado='simulacion']", "[data-plegado='motivo']", ".op-sim-detalle"]) expect(qa(sel), sel).toHaveLength(0);
    expect(texto(resultado())).not.toMatch(/Su plan|Plazo mínimo|Motivo completo|Tabla de precios/);
  });
  it("la VENTA: Recibe, ganancia real y escenario", async () => {
    await simular(vistaDuenoFicticia(decisionDe(venta("1000"))));
    const v = visible(resultado()).replace(/\s+/g, " ");
    expect(v).toMatch(/Recibe \$/);
    expect(v).toMatch(/Ganancia real \$ .* frente a su costo, ya con comisiones/);
    expect(v).toMatch(/Si espera 3 meses: .* de recibir más que hoy/);
  });
  it("el único plegado es el del cálculo (y la punta si la hay), cerrado", async () => {
    await simular(vistaDuenoFicticia(decisionDe()));
    const plegados = qa(".op-sim-resultado details") as HTMLDetailsElement[];
    expect(plegados.map((d) => d.getAttribute("data-plegado"))).toEqual(["calculo"]);
    expect(plegados.every((d) => !d.open)).toBe(true);
  });
  it("sin cifras (la decisión no se pudo calcular): la nota de por qué y ningún plegado", async () => {
    await simular(vistaDuenoFicticia({ sinCifras: "NO_CALCULADA" }));
    expect(q("[data-sin-cifras]")).not.toBeNull();
    expect(qa(".op-sim-resultado details")).toHaveLength(0);
    expect(qa("[data-cifra]")).toHaveLength(0);
  });
});

describe("la pantalla del dueño · el rótulo del salto de precio y el aviso del borde, UNA sola vez", () => {
  const todo = () => texto(m.contenedor);
  it("el rótulo sale una vez y vive dentro de la decisión; sin borde no hay aviso", async () => {
    await simular(vistaDuenoFicticia(decisionDe()));
    expect(contar(todo(), ROTULO_TICK)).toBe(1);
    expect(q("[data-tick]").closest("[data-decision]")).not.toBeNull();
    expect(contar(todo(), AVISO_BORDE)).toBe(0);
  });
  it("con el borde, el aviso sale una vez", async () => {
    const enBorde = calcularTodo(entradaCalcular({}, { precioLimite: D(10000) }));
    await simular(vistaDuenoFicticia(decisionDe(enBorde)));
    expect(contar(todo(), ROTULO_TICK)).toBe(1);
    expect(contar(todo(), AVISO_BORDE)).toBe(1);
  });
  it("sin tarifa (la decisión no trae el bloque), no hay rótulo: el dueño ya no tiene la tabla de ±2 % donde ponerlo", async () => {
    await simular(vistaDuenoFicticia(decisionDe(compra({ tarifas: {} }))));
    expect(contar(todo(), ROTULO_TICK)).toBe(0);
    expect(qa("[data-tick]")).toHaveLength(0);
  });
});

describe("la familia (sin decisión) · la pantalla de siempre", () => {
  const todo = () => texto(m.contenedor);
  it("el rótulo y el aviso, una vez, junto a la tabla de ±2 %", async () => {
    await simular(vista(practicoCon(TICK(true))));
    expect(m.contenedor.querySelector("[data-decision]")).toBeNull();
    expect(contar(todo(), ROTULO_TICK)).toBe(1);
    expect(contar(todo(), AVISO_BORDE)).toBe(1);
    expect(q("[data-notas-tabla]").contains(q("[data-tick]"))).toBe(true);
  });
  it("sin filas de sensibilidad no hay bloque del salto en la tabla", async () => {
    const sinFilas: Practico = { ...practicoCon(null, []), sensibilidad: { ...practicoCon(null, []).sensibilidad, filas: [] } };
    await simular(vista(sinFilas));
    expect(qa("table.op-sim-sensibilidad tbody tr")).toHaveLength(0);
    expect(qa("[data-tick]")).toHaveLength(0);
    expect(qa("[data-notas-tabla]")).toHaveLength(0);
  });
  it("B6: la región de la tabla lleva aria-describedby con el id de las notas, que existe y trae el texto; sin notas no cuelga", async () => {
    await simular(vista(practicoCon(TICK(false))));
    const region = q<HTMLElement>("table.op-sim-sensibilidad").closest<HTMLElement>("[role='region']")!;
    const id = region.getAttribute("aria-describedby")!;
    expect(id).toBeTruthy();
    const notas = m.contenedor.querySelector<HTMLElement>(`[id='${id}']`)!;
    expect(notas.getAttribute("data-notas-tabla")).toBe("sensibilidad");
    expect(texto(notas)).toContain("Cada porcentaje es el del precio mostrado");
    expect(region.getAttribute("aria-labelledby")).not.toBe(id);
    await simular(vista(practicoCon(null, [])));
    expect(q<HTMLElement>("table.op-sim-sensibilidad").closest("[role='region']")!.hasAttribute("aria-describedby")).toBe(false);
  });
  it("la familia no recibe veredicto, plan de la decisión ni líneas del dueño", async () => {
    await simular(vista(practicoCon(TICK(false))));
    expect(qa("[data-cifras], [data-cifra], [data-veredicto]")).toHaveLength(0);
  });
});

describe("la pantalla del dueño · simular de nuevo cierra los plegados", () => {
  const abrir = (clave: string) => act(async () => { q<HTMLDetailsElement>(`details[data-plegado='${clave}']`).open = true; });
  it("abre el cálculo, simula de nuevo y queda cerrado", async () => {
    await simular(vistaDuenoFicticia(decisionDe()));
    await abrir("calculo");
    expect(q<HTMLDetailsElement>("details[data-plegado='calculo']").open).toBe(true);
    await act(async () => { m.contenedor.querySelector("form")!.requestSubmit(); });
    expect(q<HTMLDetailsElement>("details[data-plegado='calculo']").open).toBe(false);
  });
});
