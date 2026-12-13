// @vitest-environment jsdom
// D-038 R6b · la pantalla del número: el DUEÑO ve «Simulación SIM-000123 · fecha» y la línea de condiciones bajo el título del resultado, en las dos
// pestañas, y el cliente FALLA CERRADO (sin número válido no hay resultado); la FAMILIA ve lo de hoy. `instanteYahoo` solo viaja con la foto de Yahoo sin tocar.
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Simulador } from "@/app/operar/Simulador";
import { CLAVE_MODO } from "@/app/operar/modo-resultado";
import { TEXTOS_SIMULADOR as T } from "@/app/operar/textos-simulador";
import { prohibidasEn } from "../informe/lenguaje";
import { montar, texto, type Montaje } from "../../graficas/dom";
import { CONDICIONES_FICTICIAS, GUARDADA_FICTICIA, INSTANTE_FICTICIO, NO_CONFIRMADO_TEXTO, NO_SE_GUARDO_TAMANO_TEXTO, NO_SE_GUARDO_TEXTO, NUMERO_FICTICIO, respuestaDueno, respuestaFamilia } from "../apoyo/guardada.ficticio";

const YAHOO = { precio: "2.345,50", rotulo: "Yahoo, 10:42; escriba el de trii si lo tiene", hora: "10:42", viejo: false, instante: INSTANTE_FICTICIO };
const ESPECIES = [{ id: "id-ficticia-a", nemotecnico: "FICTICIA-A", cantidad: "1.237", yahoo: YAHOO }, { id: "id-ficticia-c", nemotecnico: "FICTICIA-C", cantidad: "5" }];
const FORMATO_INSTANTE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\.000Z$/;

let m: Montaje;
let respuesta: { cuerpo: unknown; estado: number };
/** Si es true, el fetch rechaza (red caída). `espera` retiene la respuesta hasta que la prueba la suelte. */
let redCaida = false;
let espera: Promise<void> | null = null;
const cuerpos: Record<string, unknown>[] = [];
beforeEach(() => {
  respuesta = { cuerpo: respuestaDueno(), estado: 200 };
  cuerpos.length = 0;
  redCaida = false;
  espera = null;
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    cuerpos.push(JSON.parse(String(init.body)) as Record<string, unknown>);
    if (redCaida) throw new TypeError("Failed to fetch");
    if (espera !== null) await espera;
    return new Response(typeof respuesta.cuerpo === "string" ? respuesta.cuerpo : JSON.stringify(respuesta.cuerpo), { status: respuesta.estado, headers: { "content-type": "application/json" } });
  }));
  m = montar();
});
afterEach(() => { m.desmontar(); vi.unstubAllGlobals(); });

const control = <E extends HTMLElement>(id: string) => m.contenedor.querySelector<E>(`#${id}`)!;
async function cambiar(el: HTMLInputElement | HTMLSelectElement, valor: string): Promise<void> {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, valor);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
}
async function simular(esDueno: boolean, antes: () => Promise<void> = async () => undefined): Promise<void> {
  await m.pintar(createElement(Simulador, { especies: ESPECIES, esDueno }));
  await antes();
  await cambiar(control("sim-cantidad"), "3");
  await cambiar(control("sim-precio"), "2.345,50");
  await act(async () => { m.contenedor.querySelector("form")!.requestSubmit(); });
}
const numero = () => m.contenedor.querySelector("[data-numero-simulacion]");
const resultado = () => m.contenedor.querySelector(".op-sim-resultado");

describe("Simulador · simulación guardada (D-038 R6b)", () => {
  it.each(["accion", "portafolio"])("el dueño ve número, fecha y condiciones bajo el título, en la pestaña «%s», y el título los describe", async (modo) => {
    localStorage.setItem(CLAVE_MODO, modo);
    await simular(true);
    const parrafo = m.contenedor.querySelector<HTMLElement>("p#sim-guardada[data-simulacion-guardada]")!;
    expect(parrafo.className).toBe("op-sim-guardada");
    expect(texto(parrafo)).toBe(`Simulación ${NUMERO_FICTICIO} · ${GUARDADA_FICTICIA.fecha}`);
    expect(numero()!.className).toBe("op-sim-numero");
    expect(numero()!.textContent).toBe(NUMERO_FICTICIO);
    const hora = parrafo.querySelector("time")!;
    expect(hora.getAttribute("datetime")).toBe(GUARDADA_FICTICIA.fechaHora);
    expect(hora.textContent).toBe(GUARDADA_FICTICIA.fecha);
    const condiciones = m.contenedor.querySelector("p.nota[data-condiciones-simulacion]")!;
    expect(texto(condiciones)).toBe(CONDICIONES_FICTICIAS);
    const h3 = m.contenedor.querySelector(".op-sim-resultado h3")!;
    expect(h3.getAttribute("aria-describedby")).toBe("sim-guardada");
    // Orden: el título, luego el número y las condiciones.
    expect(h3.nextElementSibling).toBe(parrafo);
    expect(parrafo.nextElementSibling).toBe(condiciones);
  });

  it("sin región viva nueva: solo el estado permanente de «Calculando…»", async () => {
    await simular(true);
    expect(m.contenedor.querySelectorAll("[role=status], [aria-live]").length).toBe(1);
  });

  it("la familia, sin guardada, ve el resultado de hoy: ningún número, ninguna condición y el título sin descripción", async () => {
    respuesta = { cuerpo: respuestaFamilia(), estado: 200 };
    await simular(false);
    expect(resultado()).not.toBeNull();
    expect(numero()).toBeNull();
    expect(m.contenedor.querySelector("[data-simulacion-guardada], [data-condiciones-simulacion]")).toBeNull();
    expect(m.contenedor.querySelector(".op-sim-resultado h3")!.hasAttribute("aria-describedby")).toBe(false);
    expect(m.contenedor.querySelector("[role=alert]")).toBeNull();
  });

  it("la familia no muestra el número aunque la respuesta lo trajera", async () => {
    respuesta = { cuerpo: respuestaDueno(), estado: 200 };
    await simular(false);
    expect(resultado()).not.toBeNull();
    expect(numero()).toBeNull();
  });

  const MALAS: [string, unknown][] = [
    ["sin guardada", undefined],
    ["guardada nula", null],
    ["número mal formado", { ...GUARDADA_FICTICIA, numero: "SIM-123" }],
    ["número con texto detrás", { ...GUARDADA_FICTICIA, numero: "SIM-000123 x" }],
    ["número que no es texto", { ...GUARDADA_FICTICIA, numero: 123 }],
    ["fecha vacía", { ...GUARDADA_FICTICIA, fecha: "" }],
    ["fecha de solo espacios", { ...GUARDADA_FICTICIA, fecha: "   " }],
    ["número de cinco dígitos (SIM-12345)", { ...GUARDADA_FICTICIA, numero: "SIM-12345" }],
    ["fechaHora ausente", { numero: NUMERO_FICTICIO, fecha: GUARDADA_FICTICIA.fecha }],
    ["fechaHora que no es texto", { ...GUARDADA_FICTICIA, fechaHora: 5 }],
  ];
  it.each(MALAS)("el dueño con la respuesta «%s»: no se cree (ni su número) y dice que no se pudo confirmar si se guardó", async (_nombre, guardada) => {
    respuesta = { cuerpo: guardada === undefined ? { ok: true, vista: respuestaDueno().vista } : respuestaDueno(guardada), estado: 200 };
    await simular(true);
    expect(resultado()).toBeNull();
    expect(numero()).toBeNull();
    expect(texto(m.contenedor.querySelector("[role=alert]"))).toContain(NO_CONFIRMADO_TEXTO);
    expect(texto(m.contenedor.querySelector("[role=alert]"))).not.toContain(NO_SE_GUARDO_TEXTO);
  });

  // B1 · una entrada del cliente por caso: «no se guardó» solo se dice cuando es seguro; en lo demás, la incertidumbre.
  const alerta = () => texto(m.contenedor.querySelector("[role=alert]"));
  const sinResultado = () => { expect(resultado()).toBeNull(); expect(numero()).toBeNull(); expect(m.contenedor.querySelector("[data-condiciones-simulacion]")).toBeNull(); };
  it("el dueño con la red caída (el fetch rechaza): texto de incertidumbre, sin resultado", async () => {
    redCaida = true;
    await simular(true);
    sinResultado();
    expect(alerta()).toContain(NO_CONFIRMADO_TEXTO);
    expect(alerta()).not.toContain(NO_SE_GUARDO_TEXTO);
    expect(alerta()).not.toContain(T.FALLO);
  });
  it("el dueño con un 200 que no es JSON: texto de incertidumbre", async () => {
    respuesta = { cuerpo: "<html>proxy</html>", estado: 200 };
    await simular(true);
    sinResultado();
    expect(alerta()).toContain(NO_CONFIRMADO_TEXTO);
  });
  it("el dueño con un 200 sin `vista`: texto de incertidumbre", async () => {
    respuesta = { cuerpo: { ok: true, guardada: GUARDADA_FICTICIA }, estado: 200 };
    await simular(true);
    sinResultado();
    expect(alerta()).toContain(NO_CONFIRMADO_TEXTO);
  });
  it("el dueño con `vista: null` y un guardada válido: no revienta, no se cree ni el número", async () => {
    respuesta = { cuerpo: { ok: true, vista: null, guardada: GUARDADA_FICTICIA }, estado: 200 };
    await simular(true);
    sinResultado();
    expect(alerta()).toContain(NO_CONFIRMADO_TEXTO);
  });
  it("el dueño con un guardada válido pero la vista sin `condiciones`: no se cree ni el número", async () => {
    const { condiciones: _c, ...sinCondiciones } = respuestaDueno().vista;
    respuesta = { cuerpo: { ok: true, vista: sinCondiciones, guardada: GUARDADA_FICTICIA }, estado: 200 };
    await simular(true);
    sinResultado();
    expect(alerta()).toContain(NO_CONFIRMADO_TEXTO);
  });
  it("la familia con `vista: null` no revienta: el texto de hoy", async () => {
    respuesta = { cuerpo: { ok: true, vista: null }, estado: 200 };
    await simular(false);
    expect(resultado()).toBeNull();
    expect(alerta()).toContain(T.FALLO);
  });
  it("el dueño con un 500 del servidor que dice «no se guardó»: ese texto", async () => {
    respuesta = { cuerpo: { error: NO_SE_GUARDO_TEXTO }, estado: 500 };
    await simular(true);
    sinResultado();
    expect(alerta()).toContain(NO_SE_GUARDO_TEXTO);
    expect(alerta()).not.toContain(NO_CONFIRMADO_TEXTO);
  });
  it("el dueño con un 500 del servidor que dice «no se pudo confirmar»: ese texto", async () => {
    respuesta = { cuerpo: { error: NO_CONFIRMADO_TEXTO }, estado: 500 };
    await simular(true);
    sinResultado();
    expect(alerta()).toContain(NO_CONFIRMADO_TEXTO);
    expect(alerta()).not.toContain(NO_SE_GUARDO_TEXTO);
  });
  it("el dueño con un 500 del servidor que dice que el resultado pasa del tamaño: ese texto tal cual, sin resultado ni número", async () => {
    respuesta = { cuerpo: { error: NO_SE_GUARDO_TAMANO_TEXTO }, estado: 500 };
    await simular(true);
    sinResultado();
    expect(alerta()).toContain(NO_SE_GUARDO_TAMANO_TEXTO);
    expect(alerta()).not.toContain(NO_CONFIRMADO_TEXTO);
    expect(alerta()).not.toContain("Intente de nuevo");
  });
  it.each([["un texto que el cliente no conoce", { error: "Falla interna 4613" }], ["sin texto", {}], ["un cuerpo que no es JSON", "<html>502</html>"]])("el dueño con un 500 con %s: incertidumbre, nunca el texto ajeno", async (_n, cuerpo) => {
    respuesta = { cuerpo, estado: 500 };
    await simular(true);
    sinResultado();
    expect(alerta()).toContain(NO_CONFIRMADO_TEXTO);
    expect(alerta()).not.toContain("4613");
  });
  it("el texto de incertidumbre es el mismo que usa el servidor (una sola constante)", () => {
    expect(NO_CONFIRMADO_TEXTO).toBe(T.NO_CONFIRMADO);
  });
  it("el texto del tamaño es el mismo que usa el servidor (una sola constante)", () => {
    expect(NO_SE_GUARDO_TAMANO_TEXTO).toBe(T.NO_SE_GUARDO_TAMANO);
  });
  it("los tres textos pasan el candado de lenguaje y ninguno dice «no se guarda»", () => {
    for (const t of [T.NO_SE_GUARDO, T.NO_CONFIRMADO, T.NO_SE_GUARDO_TAMANO]) {
      expect(prohibidasEn(t)).toEqual([]);
      expect(t).not.toMatch(/no\s+se\s+guard(a|an)\b/i);
    }
  });

  // R8b · el encabezado «No se pudo simular con lo escrito:» contradice los textos del dueño: solo va en los errores de campo y en todo lo de la familia.
  const encabezado = () => m.contenedor.querySelector("[role=alert] > p");
  it.each([
    ["la red caída", () => { redCaida = true; }],
    ["un 500 «no se guardó»", () => { respuesta = { cuerpo: { error: NO_SE_GUARDO_TEXTO }, estado: 500 }; }],
    ["un 500 «no se pudo confirmar»", () => { respuesta = { cuerpo: { error: NO_CONFIRMADO_TEXTO }, estado: 500 }; }],
    ["un 500 del tamaño", () => { respuesta = { cuerpo: { error: NO_SE_GUARDO_TAMANO_TEXTO }, estado: 500 }; }],
    ["un 500 del dueño con el texto FALLO (la ruta solo lo emite antes de guardar)", () => { respuesta = { cuerpo: { error: T.FALLO }, estado: 500 }; }],
    ["un 500 con un texto ajeno", () => { respuesta = { cuerpo: { error: "otro" }, estado: 500 }; }],
    ["una respuesta que no valida", () => { respuesta = { cuerpo: { ok: true, vista: null }, estado: 200 }; }],
  ])("el dueño con %s: la alerta no lleva el encabezado de errores de campo, y tiene el foco", async (_n, preparar) => {
    preparar();
    await simular(true);
    const a = m.contenedor.querySelector<HTMLElement>("[role=alert]")!;
    expect(a).not.toBeNull();
    expect(texto(a)).not.toContain(T.ERRORES);
    expect(a.querySelectorAll("li")).toHaveLength(1);
    expect(document.activeElement).toBe(a);
  });
  it("un 400 del dueño con campos conserva el encabezado, y la familia con un 500 también", async () => {
    respuesta = { cuerpo: { error: "x", campos: ["cantidad"] }, estado: 400 };
    await simular(true);
    expect(texto(encabezado())).toBe(T.ERRORES);
    respuesta = { cuerpo: { error: "x" }, estado: 500 };
    m.desmontar(); m = montar();
    await simular(false);
    expect(texto(encabezado())).toBe(T.ERRORES);
  });
  it("el dueño con un 500 cuyo texto es FALLO: muestra «no se guardó», nunca FALLO ni la incertidumbre; la familia con ese 500 sigue viendo FALLO", async () => {
    respuesta = { cuerpo: { error: T.FALLO }, estado: 500 };
    await simular(true);
    const a = texto(m.contenedor.querySelector("[role=alert]"));
    expect(a).toContain(NO_SE_GUARDO_TEXTO);
    expect(a).not.toContain(T.FALLO);
    expect(a).not.toContain("confirmar");
    m.desmontar(); m = montar();
    await simular(false);
    expect(texto(m.contenedor.querySelector("[role=alert]"))).toContain(T.FALLO);
  });
  it("un 500 del servidor que dice «no se guardó» no cae en la incertidumbre (el servidor sabía)", async () => {
    respuesta = { cuerpo: { error: NO_SE_GUARDO_TEXTO }, estado: 500 };
    await simular(true);
    expect(texto(m.contenedor.querySelector("[role=alert]"))).not.toContain("confirmar");
  });

  // A4 · el doble envío y lo que viaja.
  it("doble clic (dos envíos seguidos): un solo fetch, y el número que se ve es el de esa respuesta", async () => {
    const suelta = { ...GUARDADA_FICTICIA, numero: "SIM-000777" };
    respuesta = { cuerpo: respuestaDueno(suelta), estado: 200 };
    let liberar: () => void = () => undefined;
    espera = new Promise<void>((r) => { liberar = r; });
    await simular(true);
    await act(async () => { m.contenedor.querySelector("form")!.requestSubmit(); });
    await act(async () => { m.contenedor.querySelector("form")!.requestSubmit(); });
    expect(cuerpos).toHaveLength(1);
    await act(async () => { liberar(); });
    expect(cuerpos).toHaveLength(1);
    expect(numero()!.textContent).toBe("SIM-000777");
  });

  it("el dueño con un 500: «La simulación no se guardó. Intente de nuevo.», sin resultado y sin número", async () => {
    respuesta = { cuerpo: { error: NO_SE_GUARDO_TEXTO }, estado: 500 };
    await simular(true);
    expect(resultado()).toBeNull();
    expect(numero()).toBeNull();
    expect(texto(m.contenedor.querySelector("[role=alert]"))).toContain(NO_SE_GUARDO_TEXTO);
    expect(texto(m.contenedor.querySelector("[role=alert]"))).not.toContain(T.FALLO);
  });

  it("la familia con un 500 sigue con el texto de hoy", async () => {
    respuesta = { cuerpo: { error: "x" }, estado: 500 };
    await simular(false);
    expect(texto(m.contenedor.querySelector("[role=alert]"))).toContain(T.FALLO);
    expect(texto(m.contenedor)).not.toContain(NO_SE_GUARDO_TEXTO);
  });

  it("el texto del 500 es el mismo que usa el servidor (una sola constante)", () => {
    expect(NO_SE_GUARDO_TEXTO).toBe(T.NO_SE_GUARDO);
  });
});

describe("Simulador · instanteYahoo (D-038 R6b)", () => {
  it("con la foto de Yahoo sin tocar, el pedido suma instanteYahoo con el formato del minuto UTC", async () => {
    await simular(true);
    expect(cuerpos[0]!.instanteYahoo).toBe(INSTANTE_FICTICIO);
    expect(String(cuerpos[0]!.instanteYahoo)).toMatch(FORMATO_INSTANTE);
  });

  it("con el campo editado, no va la clave", async () => {
    await simular(true, () => cambiar(control("sim-precio-actual"), "2.400"));
    expect("instanteYahoo" in cuerpos[0]!).toBe(false);
  });

  it("editado y vuelto a escribir igual, tampoco va (ya no es la foto sin tocar)", async () => {
    await simular(true, async () => { await cambiar(control("sim-precio-actual"), "2.400"); await cambiar(control("sim-precio-actual"), "2.345,50"); });
    expect("instanteYahoo" in cuerpos[0]!).toBe(false);
  });

  it("con el precio actual editado en la especie A y un cambio a la especie B que también tiene foto: viaja el instante de B", async () => {
    const INSTANTE_B = "2027-12-04T15:41:00.000Z";
    const especies = [ESPECIES[0]!, { id: "id-ficticia-b", nemotecnico: "FICTICIA-B", cantidad: "9", yahoo: { ...YAHOO, precio: "1.100", instante: INSTANTE_B } }];
    await m.pintar(createElement(Simulador, { especies, esDueno: true }));
    await cambiar(control("sim-precio-actual"), "2.400");
    await cambiar(control("sim-especie"), "id-ficticia-b");
    await cambiar(control("sim-cantidad"), "3");
    await cambiar(control("sim-precio"), "1.100");
    await act(async () => { m.contenedor.querySelector("form")!.requestSubmit(); });
    expect(cuerpos).toHaveLength(1);
    expect(cuerpos[0]!.instrumentoId).toBe("id-ficticia-b");
    expect(cuerpos[0]!.instanteYahoo).toBe(INSTANTE_B);
  });

  it("sin foto de Yahoo (otra especie), no va la clave", async () => {
    await simular(true, () => cambiar(control("sim-especie"), "id-ficticia-c"));
    expect("instanteYahoo" in cuerpos[0]!).toBe(false);
  });

  it("una foto con un instante que no cumple el formato no se envía", async () => {
    await m.pintar(createElement(Simulador, { especies: [{ ...ESPECIES[0]!, yahoo: { ...YAHOO, instante: "ayer" } }], esDueno: true }));
    await cambiar(control("sim-cantidad"), "3");
    await act(async () => { m.contenedor.querySelector("form")!.requestSubmit(); });
    expect("instanteYahoo" in cuerpos[0]!).toBe(false);
  });

  it("D-039 fase 1 · el dueño (con su vista real, con `decision`) no tiene «Explicar con IA» aunque `explicar` esté activo; la foto sin tocar sí viaja como instanteYahoo", async () => {
    await m.pintar(createElement(Simulador, { especies: ESPECIES, esDueno: true, explicar: true }));
    await cambiar(control("sim-cantidad"), "3");
    await act(async () => { m.contenedor.querySelector("form")!.requestSubmit(); });
    expect(cuerpos[0]!.instanteYahoo).toBe(INSTANTE_FICTICIO);
    expect(resultado()).not.toBeNull();
    expect(m.contenedor.querySelector("button.op-explicar-boton")).toBeNull();
    expect(cuerpos).toHaveLength(1);
  });
});
