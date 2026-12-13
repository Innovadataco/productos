// @vitest-environment jsdom
// S-PUNTA · el formulario del simulador: la punta (compra, venta y hora de trii) va en un «Datos de trii (opcional)» CERRADO. Sin punta, el pedido es
// el de siete claves de siempre; con ella suma tres claves; el aviso de una punta ignorada se ve en el resultado; y «Explicar con IA» sigue
// recibiendo solo las siete claves (esa ruta las exige exactas). Datos inventados (FICTICIA-*, 2027).
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Simulador } from "@/app/operar/Simulador";
import { TEXTOS_SIMULADOR as T } from "@/app/operar/textos-simulador";
import type { VistaFamilia } from "@/app/operar/tipos-simulador";
import { montar, texto, type Montaje } from "../../graficas/dom";
import { respuestaDueno, vistaDuenoFicticia } from "../apoyo/guardada.ficticio";
import { LISTA_COMPRA, senalesDueno, sinDato } from "../decision/apoyo/senales.ficticio";
import { PUNTA_IGNORADA } from "@/app/operar/textos-simulador";

const ESPECIES = [{ id: "id-ficticia-a", nemotecnico: "FICTICIA-A", cantidad: "1.237" }];
const HUELLA = "11".repeat(32);
const vista = (extra: Partial<VistaFamilia> = {}): VistaFamilia => ({
  especies: [{ nemotecnico: "FICTICIA-A", operada: true, cantidadAntes: "1.237", cantidadDespues: "1.240", pesoAntes: "20,00 %", pesoDespues: "30,00 %" }],
  valorOrden: "$ 13.839,81", comision: { fuente: "TARIFA", valor: "$ 49,95", texto: "calculada con su tarifa" },
  cajaAntes: "$ 37.911,47", cajaDespues: "$ 24.021,70", cajaFuente: "Caja certificada.", valorAccionesAntes: "$ 5.711.154", valorAccionesDespues: "$ 5.725.004",
  reglas: [], avisos: [], notas: [],
  analisis: { filas: [], escenarios: [], partida: [], notaCaja: "Nota.", paraRevisar: [], aparecen: [], desaparecen: [], frases: [], rotulo: "Rótulo.", huellaCambios: HUELLA, puedeExplicar: true },
  ...extra,
});

let m: Montaje;
let siguiente: VistaFamilia;
let respuestaDelDueno: unknown = null;
const llamadas: { url: string; init: RequestInit }[] = [];
const servidor = async (url: string, init: RequestInit = {}): Promise<Response> => {
  llamadas.push({ url, init });
  if (url === "/api/operar/simular") return new Response(JSON.stringify(respuestaDelDueno ?? { ok: true, vista: siguiente }), { status: 200 });
  return new Response(JSON.stringify({ estado: "EN_CURSO" }), { status: 200 });
};
beforeEach(() => { siguiente = vista(); respuestaDelDueno = null; llamadas.length = 0; vi.stubGlobal("fetch", vi.fn(servidor)); m = montar(); });
afterEach(() => { m.desmontar(); vi.unstubAllGlobals(); });

const control = <E extends HTMLElement>(id: string) => m.contenedor.querySelector<E>(`#${id}`)!;
async function cambiar(el: HTMLInputElement, valor: string): Promise<void> {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, valor);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const simular = async () => { await act(async () => { m.contenedor.querySelector("form")!.requestSubmit(); }); await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const cuerpoDe = (i: number) => JSON.parse(String(llamadas[i]!.init.body)) as Record<string, string>;
async function pintar(explicar = false, esDueno = false): Promise<void> {
  await m.pintar(createElement(Simulador, { especies: ESPECIES, explicar, ...(esDueno ? { esDueno } : {}) }));
  await cambiar(control("sim-cantidad"), "3");
  await cambiar(control("sim-precio"), "4.613,27");
}
const plegado = () => m.contenedor.querySelector<HTMLDetailsElement>("details.op-sim-mas-datos")!;

describe("el plegado «Datos de trii (opcional)»", () => {
  it("existe, está cerrado y trae los tres campos de la punta con su etiqueta", async () => {
    await pintar();
    expect(plegado()).not.toBeNull();
    expect(plegado().open).toBe(false);
    expect(plegado().querySelector("summary")!.textContent).toBe(T.MAS_DATOS);
    expect(T.MAS_DATOS).toBe("Datos de trii (opcional)");
    for (const id of ["sim-punta-compra", "sim-punta-venta", "sim-punta-hora"]) expect(plegado().querySelector(`#${id}`), id).not.toBeNull();
    for (const [id, etiqueta] of [["sim-punta-compra", T.PUNTA_COMPRA], ["sim-punta-venta", T.PUNTA_VENTA], ["sim-punta-hora", T.PUNTA_HORA]] as const) {
      expect(m.contenedor.querySelector(`label[for='${id}']`)!.textContent).toBe(etiqueta);
    }
  });
  it("los campos obligatorios quedan fuera del plegado; el precio actual (opcional) entra en él (ajuste del formulario mínimo)", async () => {
    await pintar();
    for (const id of ["sim-especie", "sim-lado", "sim-cantidad", "sim-precio", "sim-comisionista"]) expect(plegado().querySelector(`#${id}`), id).toBeNull();
    for (const id of ["sim-precio-actual"]) expect(plegado().querySelector(`#${id}`), id).not.toBeNull();
  });
  it("los campos son de texto, con tope de largo", async () => {
    await pintar();
    for (const id of ["sim-punta-compra", "sim-punta-venta", "sim-punta-hora"]) {
      const c = control<HTMLInputElement>(id);
      expect(c.type).toBe("text");
      expect(c.maxLength).toBeGreaterThan(0);
    }
  });
});

describe("la hora de la punta (PUNTA-REV M1)", () => {
  it("no pide teclado numérico: en el celular no deja escribir «:»", async () => {
    await pintar();
    const hora = control<HTMLInputElement>("sim-punta-hora");
    expect(hora.type).toBe("text");
    expect(hora.getAttribute("inputmode")).toBeNull();
    expect(hora.inputMode).not.toBe("numeric");
  });
  it("los precios de la punta siguen con teclado decimal (llevan coma)", async () => {
    await pintar();
    for (const id of ["sim-punta-compra", "sim-punta-venta"]) expect(control<HTMLInputElement>(id).getAttribute("inputmode"), id).toBe("decimal");
  });
});

describe("el pedido", () => {
  it("sin punta: EXACTAMENTE las siete claves de siempre", async () => {
    await pintar();
    await simular();
    expect(Object.keys(cuerpoDe(0)).sort()).toEqual(["cantidad", "comisionista", "instrumentoId", "lado", "precioActual", "precioLimite", "saldoComisionista"]);
  });
  it("con punta: suma puntaCompra, puntaVenta y puntaHora tal como se escribieron", async () => {
    await pintar();
    await cambiar(control("sim-punta-compra"), "1.295");
    await cambiar(control("sim-punta-venta"), "1.305");
    await cambiar(control("sim-punta-hora"), "10:35");
    await simular();
    expect(cuerpoDe(0)).toMatchObject({ puntaCompra: "1.295", puntaVenta: "1.305", puntaHora: "10:35" });
    expect(Object.keys(cuerpoDe(0))).toHaveLength(10);
  });
  it("si se borra lo escrito, el pedido vuelve a las siete claves", async () => {
    await pintar();
    await cambiar(control("sim-punta-compra"), "1.295");
    await cambiar(control("sim-punta-compra"), "");
    await simular();
    expect(Object.keys(cuerpoDe(0))).toHaveLength(7);
  });
  it("«Explicar con IA» recibe solo las siete claves más la huella aunque haya punta", async () => {
    await pintar(true);
    await cambiar(control("sim-punta-compra"), "1.295");
    await cambiar(control("sim-punta-venta"), "1.305");
    await simular();
    await act(async () => { m.contenedor.querySelector<HTMLButtonElement>("button.op-explicar-boton")!.click(); });
    const explicar = llamadas.find((l) => l.url === "/api/operar/explicar" && l.init.method === "POST")!;
    const cuerpo = JSON.parse(String(explicar.init.body)) as Record<string, string>;
    expect(Object.keys(cuerpo).sort()).toEqual(["cantidad", "comisionista", "huellaCambios", "instrumentoId", "lado", "precioActual", "precioLimite", "saldoComisionista"]);
  });
});

describe("el aviso de una punta ignorada", () => {
  it("la FAMILIA lo ve en el resultado, como texto, sin región viva (como siempre)", async () => {
    siguiente = vista({ avisoPunta: "Punta ignorada: la compra supera la venta." });
    await pintar();
    await simular();
    const aviso = m.contenedor.querySelector<HTMLElement>("[data-punta-ignorada]")!;
    expect(texto(aviso)).toBe("Punta ignorada: la compra supera la venta.");
    expect(aviso.closest("[aria-live], [role='alert'], [role='status']")).toBeNull();
  });
  it("sin aviso no hay nada", async () => {
    await pintar();
    await simular();
    expect(m.contenedor.querySelector("[data-punta-ignorada]")).toBeNull();
  });
});

describe("el aviso de una punta ignorada · el DUEÑO lo conserva a la vista en los cuatro motivos (Fábrica 12:07, revierte 11:36)", () => {
  const CON_AVISO = (motivo: keyof typeof PUNTA_IGNORADA) => ({ ...vistaDuenoFicticia(), avisoPunta: PUNTA_IGNORADA[motivo] });
  const senalesConPuntas = (puntas: Record<string, unknown>) => senalesDueno(LISTA_COMPRA.map((l) => (l.clave === "puntas" ? puntas : l)));
  const avisoCon = async (motivo: keyof typeof PUNTA_IGNORADA, senales: unknown): Promise<string | null> => {
    respuestaDelDueno = respuestaDueno(undefined, CON_AVISO(motivo), senales as never);
    await pintar(false, true);
    await simular();
    const a = m.contenedor.querySelector<HTMLElement>("[data-punta-ignorada]");
    return a === null ? null : texto(a);
  };
  const MOTIVOS = ["NO_VALIDA", "COMPRA_MAYOR_QUE_VENTA", "HORA_NO_VALIDA", "FALTA_UNA"] as const;
  it("la lista de motivos está completa: son los cuatro de PUNTA_IGNORADA", () => {
    expect(Object.keys(PUNTA_IGNORADA).sort()).toEqual([...MOTIVOS].sort());
  });
  it.each(MOTIVOS)("%s, con la señal 7 SIN_DATO por ese motivo: el aviso sigue a la vista y la señal 7 sigue en el detalle con su motivo", async (motivo) => {
    expect(await avisoCon(motivo, senalesConPuntas(sinDato("puntas", motivo)))).toBe(PUNTA_IGNORADA[motivo]);
    expect(m.contenedor.querySelector("li[data-senal='puntas']")!.getAttribute("data-estado")).toBe("SIN_DATO");
  });
  it.each(MOTIVOS)("%s, con las señales degradadas (senales null): el aviso se queda", async (motivo) => {
    expect(await avisoCon(motivo, null)).toBe(PUNTA_IGNORADA[motivo]);
  });
  it("con la decisión SIN CIFRAS y señales con dato: el aviso de punta y el detalle de las señales salen juntos (react #1)", async () => {
    respuestaDelDueno = respuestaDueno(undefined, { ...vistaDuenoFicticia({ sinCifras: "OCUPADO" }), avisoPunta: PUNTA_IGNORADA.NO_VALIDA }, senalesDueno(LISTA_COMPRA));
    await pintar(false, true);
    await simular();
    expect(texto(m.contenedor.querySelector<HTMLElement>("[data-punta-ignorada]"))).toBe(PUNTA_IGNORADA.NO_VALIDA);
    expect(m.contenedor.querySelector("[data-sin-cifras='OCUPADO']")).not.toBeNull();
    expect(m.contenedor.querySelector("li[data-senal='dividendo']")).not.toBeNull();
    expect(m.contenedor.querySelector("li[data-senal='comision']")).not.toBeNull();
  });
  it("sin aviso en la vista no hay nada, tampoco para el dueño", async () => {
    respuestaDelDueno = respuestaDueno();
    await pintar(false, true);
    await simular();
    expect(m.contenedor.querySelector("[data-punta-ignorada]")).toBeNull();
  });
});

describe("el aviso de la punta ignorada: una sola línea corta a la vista", () => {
  const LARGO_MAXIMO = 48;
  it("cada motivo se dice en una línea de no más de 48 caracteres que empieza por «Punta ignorada:»", async () => {
    const { PUNTA_IGNORADA } = await import("@/app/operar/textos-simulador");
    expect(Object.keys(PUNTA_IGNORADA).sort()).toEqual(["COMPRA_MAYOR_QUE_VENTA", "FALTA_UNA", "HORA_NO_VALIDA", "NO_VALIDA"]);
    for (const [k, t] of Object.entries(PUNTA_IGNORADA)) {
      expect(t.startsWith("Punta ignorada: "), k).toBe(true);
      expect(t.length, `${k}: ${t}`).toBeLessThanOrEqual(LARGO_MAXIMO);
      expect(t.includes("\n"), k).toBe(false);
    }
  });
});
