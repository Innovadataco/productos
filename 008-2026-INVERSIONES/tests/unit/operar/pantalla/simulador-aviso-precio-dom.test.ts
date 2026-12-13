// @vitest-environment jsdom
// El simulador de /operar, el aviso del precio por acción: el rótulo del campo es «Precio por acción ($)»; si lo escrito se aleja más del 20 % del último precio
// que conoce el sistema (la referencia: el de trii escrito, si no el de Yahoo, si no el último cierre; NO lo que haya en «Precio actual») la simulación NO se envía y sale un aviso que se anuncia por el foco en su primer botón (sin role=alert, para no anunciarlo dos veces) y da el foco a su primer botón.
// El aviso cita su fuente (con «dato viejo» si Yahoo lo es, o con la fecha del cierre), también el del total. Mientras está a la vista, Simular queda aria-disabled y se describe con el aviso;
// ni el clic ni Enter envían y Enter devuelve el foco a «Corregir». «Corregir» devuelve el foco al campo del precio; «Seguir así» simula con lo escrito. Sin último precio, o dentro del 20 %, se envía como siempre. Datos inventados.
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Simulador } from "@/app/operar/Simulador";
import { TEXTOS_SIMULADOR as T } from "@/app/operar/textos-simulador";
import { montar, texto, type Montaje } from "../../graficas/dom";
import { prohibidasEn } from "../informe/lenguaje";

const ESPECIES = [{ id: "id-ficticia-a", nemotecnico: "FICTICIA-A", cantidad: "1.237" }];
const CON_YAHOO = [{ ...ESPECIES[0]!, yahoo: { precio: "1.000", rotulo: "Yahoo, 10:35; escriba el de trii si lo tiene" } }];
const TEXTO_TOTAL = "¿Quiso decir $ 1.000 por acción? (precio de trii Pro). Escribió el total, no el precio por acción.";
const TOTAL_YAHOO = "¿Quiso decir $ 1.000 por acción? (precio de Yahoo). Escribió el total, no el precio por acción.";
const TOTAL_YAHOO_VIEJO = "¿Quiso decir $ 1.000 por acción? (precio de Yahoo, dato viejo). Escribió el total, no el precio por acción.";
const TOTAL_CIERRE = "¿Quiso decir $ 1.000 por acción? (último cierre del 12-mar-2027). Escribió el total, no el precio por acción.";
const VIEJO = [{ ...ESPECIES[0]!, yahoo: { precio: "1.000", rotulo: "Yahoo, 10:35 (dato viejo); escriba el de trii si lo tiene", hora: "10:35", viejo: true } }];
const LEJOS_YAHOO_VIEJO = "El precio está a más del 20 % del precio de Yahoo (dato viejo) ($ 1.000). ¿Es correcto?";
const TEXTO_LEJOS = "El precio está a más del 20 % del precio de trii Pro ($ 1.000). ¿Es correcto?";
const TEXTO_LEJOS_YAHOO = "El precio está a más del 20 % del precio de Yahoo ($ 1.000). ¿Es correcto?";
const TEXTO_LEJOS_CIERRE = "El precio está a más del 20 % del último cierre del 12-mar-2027 ($ 1.000). ¿Es correcto?";
const CON_CIERRE = [{ ...ESPECIES[0]!, cierre: { precio: "1.000", fecha: "12-mar-2027" } }];
const TODAS_LAS_FUENTES = [{ ...ESPECIES[0]!, yahoo: { precio: "1.000", rotulo: "Yahoo, 10:35; escriba el de trii si lo tiene" }, cierre: { precio: "900", fecha: "12-mar-2027" } }];
const simular = () => m.contenedor.querySelector<HTMLButtonElement>("button.op-sim-boton[type=submit]")!;

let m: Montaje;
const fetchFalso = vi.fn((_url: string, _init: RequestInit) => new Promise<Response>(() => {}));
beforeEach(() => { fetchFalso.mockClear(); vi.stubGlobal("fetch", fetchFalso); m = montar(); });
afterEach(() => { m.desmontar(); vi.unstubAllGlobals(); });

const control = <E extends HTMLElement>(id: string) => m.contenedor.querySelector<E>(`#${id}`)!;
async function cambiar(el: HTMLInputElement, valor: string): Promise<void> {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, valor);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const enviar = async () => { await act(async () => { m.contenedor.querySelector("form")!.requestSubmit(); }); };
const alerta = () => m.contenedor.querySelector<HTMLElement>("[data-aviso-precio]");
const botones = () => [...(alerta()?.querySelectorAll("button") ?? [])];
const pulsar = async (b: HTMLElement) => { await act(async () => { b.click(); }); };
async function escribir(cantidad: string, precio: string, actual?: string, especies: Parameters<typeof Simulador>[0]["especies"] = ESPECIES): Promise<void> {
  await m.pintar(createElement(Simulador, { especies }));
  await cambiar(control<HTMLInputElement>("sim-cantidad"), cantidad);
  await cambiar(control<HTMLInputElement>("sim-precio"), precio);
  if (actual !== undefined) await cambiar(control<HTMLInputElement>("sim-precio-actual"), actual);
}

describe("el rótulo del campo", () => {
  it("es «Precio por acción ($)»", async () => {
    await m.pintar(createElement(Simulador, { especies: ESPECIES }));
    expect(T.PRECIO).toBe("Precio por acción ($)");
    expect(texto(m.contenedor.querySelector("label[for=sim-precio]"))).toBe("Precio por acción ($)");
  });
});

describe("el aviso del total", () => {
  it("con el total en vez del precio no envía, avisa con «total» y el último precio (el del campo precio actual)", async () => {
    await escribir("10", "10.000", "1.000");
    await enviar();
    expect(fetchFalso).not.toHaveBeenCalled();
    expect(texto(alerta())).toContain(TEXTO_TOTAL);
    expect(texto(alerta())).toContain("total");
  });

  it("el último precio también puede ser el de Yahoo que prellena el campo", async () => {
    await escribir("10", "10.000", undefined, CON_YAHOO);
    await enviar();
    expect(fetchFalso).not.toHaveBeenCalled();
    expect(texto(alerta())).toContain(TOTAL_YAHOO);
  });

  // Ajuste (doble anuncio): el aviso ya no es role=alert; el foco en «Corregir», que se describe con el texto, lo anuncia una sola vez.
  it("el aviso se anuncia una sola vez (sin role=alert: el foco en «Corregir» lo lee), da el foco a su primer botón y no suma regiones vivas", async () => {
    await escribir("10", "10.000", "1.000");
    await enviar();
    expect(alerta()!.getAttribute("role")).toBeNull();
    expect(alerta()!.querySelector("[role=alert], [aria-live]")).toBeNull();
    expect(botones().map((b) => texto(b))).toEqual(["Corregir", "Seguir así"]);
    expect(document.activeElement).toBe(botones()[0]);
    expect(m.contenedor.querySelectorAll("[role=alert]")).toHaveLength(0);
    expect(m.contenedor.querySelectorAll("[role=status], [aria-live]")).toHaveLength(1);
    expect(botones().every((b) => b.getAttribute("type") === "button")).toBe(true);
  });

  it("sus textos no aconsejan (candado de lenguaje)", () => {
    for (const t of [TEXTO_TOTAL, TOTAL_YAHOO, TOTAL_YAHOO_VIEJO, TOTAL_CIERRE, LEJOS_YAHOO_VIEJO, TEXTO_LEJOS, T.AVISO_CORREGIR, T.AVISO_SEGUIR]) expect(prohibidasEn(t), t).toEqual([]);
    expect([T.AVISO_CORREGIR, T.AVISO_SEGUIR]).toEqual(["Corregir", "Seguir así"]);
  });
});

describe("cuándo no avisa y cuándo da el aviso general", () => {
  it("un valor dentro del 20 % del último precio se envía como siempre", async () => {
    await escribir("10", "1.150", "1.000");
    await enviar();
    expect(alerta()).toBeNull();
    expect(fetchFalso).toHaveBeenCalledTimes(1);
  });

  it("fuera del 20 % sin parecer un total, el aviso general", async () => {
    await escribir("10", "5.000", "1.000");
    await enviar();
    expect(fetchFalso).not.toHaveBeenCalled();
    expect(texto(alerta())).toContain(TEXTO_LEJOS);
    expect(texto(alerta())).not.toContain("Escribió el total");
  });

  it("sin referencia (sin trii, sin Yahoo y sin cierre) no avisa, por lejos que esté lo escrito", async () => {
    await escribir("10", "99.999");
    await enviar();
    expect(alerta()).toBeNull();
    expect(fetchFalso).toHaveBeenCalledTimes(1);
  });

  // Ajuste (antes: «un campo de precio actual que se vació a mano no deja el precio de Yahoo: sin último precio, no avisa»): la referencia ya no es «Precio actual».
  it("un campo de precio actual vacío NO quita la referencia: avisa contra el precio de Yahoo", async () => {
    await escribir("10", "50.000", "", CON_YAHOO);
    await enviar();
    expect(fetchFalso).not.toHaveBeenCalled();
    expect(texto(alerta())).toContain(TEXTO_LEJOS_YAHOO);
  });
});

describe("los botones", () => {
  it("«Corregir» quita el aviso, no envía y devuelve el foco al campo del precio, con lo escrito intacto", async () => {
    await escribir("10", "10.000", "1.000");
    await enviar();
    await pulsar(botones()[0]!);
    expect(alerta()).toBeNull();
    expect(fetchFalso).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(control("sim-precio"));
    expect(control<HTMLInputElement>("sim-precio").value).toBe("10.000");
  });

  it("«Seguir así» simula con el valor escrito, tal cual", async () => {
    await escribir("10", "10.000", "1.000");
    await enviar();
    await pulsar(botones()[1]!);
    expect(fetchFalso).toHaveBeenCalledTimes(1);
    const cuerpo = JSON.parse(String(fetchFalso.mock.calls[0]![1].body)) as Record<string, string>;
    expect(cuerpo).toMatchObject({ cantidad: "10", precioLimite: "10.000", precioActual: "1.000" });
    expect(alerta()).toBeNull();
    expect(texto(m.contenedor)).toContain(T.CALCULANDO);
  });

  it("si se cambia el precio con el aviso a la vista, el aviso (que ya no habla de lo escrito) desaparece y no se envía nada", async () => {
    await escribir("10", "10.000", "1.000");
    await enviar();
    await cambiar(control<HTMLInputElement>("sim-precio"), "1.010");
    expect(alerta()).toBeNull();
    expect(fetchFalso).not.toHaveBeenCalled();
    await enviar();
    expect(fetchFalso).toHaveBeenCalledTimes(1);
  });
});

describe("el aviso que se puede leer y que no queda vivo", () => {
  it("«Corregir» se describe con el texto del aviso (el foco salta ahí y el lector debe oírlo)", async () => {
    await escribir("10", "10.000", "1.000");
    await enviar();
    const corregir = botones()[0]!;
    const ref = corregir.getAttribute("aria-describedby");
    expect(ref).not.toBeNull();
    const parrafo = m.contenedor.querySelector<HTMLElement>(`[id="${ref}"]`)!;
    expect(parrafo.tagName).toBe("P");
    expect(alerta()!.contains(parrafo)).toBe(true);
    expect(texto(parrafo)).toBe(TEXTO_TOTAL);
    expect(m.contenedor.querySelectorAll(`[id="${ref}"]`)).toHaveLength(1);
  });

  it("Enter (otro envío) mientras calcula no muestra el aviso ni vacía el estado «Calculando…»", async () => {
    await escribir("10", "10.000", "1.000");
    await enviar();
    await pulsar(botones()[1]!);
    expect(fetchFalso).toHaveBeenCalledTimes(1);
    expect(texto(m.contenedor.querySelector("[data-sim-estado]"))).toBe(T.CALCULANDO);
    await enviar();
    expect(alerta()).toBeNull();
    expect(texto(m.contenedor.querySelector("[data-sim-estado]"))).toBe(T.CALCULANDO);
    expect(fetchFalso).toHaveBeenCalledTimes(1);
  });

  it("editar un campo relevante con el aviso abierto lo cierra para siempre: al volver al valor de antes no reaparece sin foco", async () => {
    for (const [id, otro, antes] of [["sim-precio", "1.010", "10.000"], ["sim-cantidad", "11", "10"], ["sim-precio-actual", "1.001", "1.000"]] as const) {
      await escribir("10", "10.000", "1.000");
      await enviar();
      expect(alerta(), id).not.toBeNull();
      await cambiar(control<HTMLInputElement>(id), otro);
      expect(alerta(), `${id}: editado`).toBeNull();
      await cambiar(control<HTMLInputElement>(id), antes);
      expect(alerta(), `${id}: vuelto al valor de antes`).toBeNull();
      m.desmontar();
      m = montar();
    }
  });

  it("cambiar de especie con el aviso abierto también lo cierra", async () => {
    const dos = [...ESPECIES, { id: "id-ficticia-b", nemotecnico: "FICTICIA-B", cantidad: "5" }];
    await escribir("10", "10.000", "1.000", dos);
    await enviar();
    expect(alerta()).not.toBeNull();
    const sel = control<HTMLSelectElement>("sim-especie");
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(sel, "id-ficticia-b");
      sel.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(alerta()).toBeNull();
  });
});

describe("la referencia es el último precio que conoce el sistema, no el campo «Precio actual»", () => {
  it("con «Precio actual» vacío y un último cierre, +900 % avisa citando el cierre y no envía", async () => {
    await escribir("10", "10.000", undefined, CON_CIERRE);
    await enviar();
    expect(fetchFalso).not.toHaveBeenCalled();
    expect(texto(alerta())).toContain(TOTAL_CIERRE);
    m.desmontar();
    m = montar();
    await escribir("10", "50.000", undefined, CON_CIERRE);
    await enviar();
    expect(fetchFalso).not.toHaveBeenCalled();
    expect(texto(alerta())).toContain(TEXTO_LEJOS_CIERRE);
  });

  it("con Yahoo viejo, el aviso general y el del total lo dicen: «dato viejo»", async () => {
    await escribir("10", "50.000", undefined, VIEJO);
    await enviar();
    expect(texto(alerta())).toContain(LEJOS_YAHOO_VIEJO);
    m.desmontar();
    m = montar();
    await escribir("10", "10.000", undefined, VIEJO);
    await enviar();
    expect(texto(alerta())).toContain(TOTAL_YAHOO_VIEJO);
  });

  it("con Yahoo y «Precio actual» vacío, avisa citando a Yahoo", async () => {
    await escribir("10", "50.000", undefined, CON_YAHOO);
    await enviar();
    expect(texto(alerta())).toContain(TEXTO_LEJOS_YAHOO);
  });

  it("Yahoo gana al cierre; el trii escrito gana a los dos", async () => {
    await escribir("10", "50.000", undefined, TODAS_LAS_FUENTES);
    await enviar();
    expect(texto(alerta())).toContain(TEXTO_LEJOS_YAHOO);
    m.desmontar();
    m = montar();
    // El trii se escribe distinto del de Yahoo (el mismo valor no dispara el evento de cambio en el campo prellenado).
    await escribir("10", "50.000", "1.050", TODAS_LAS_FUENTES);
    await enviar();
    expect(texto(alerta())).toContain(TEXTO_LEJOS.replace("1.000", "1.050"));
  });

  it("el trii escrito es la referencia aunque Yahoo diga otra cosa (el aviso cita el de trii)", async () => {
    await escribir("10", "50.000", "1.000", [{ ...CON_YAHOO[0]!, yahoo: { precio: "40.000", rotulo: "Yahoo, 10:35; escriba el de trii si lo tiene" } }]);
    await enviar();
    expect(texto(alerta())).toContain(TEXTO_LEJOS);
  });

  it("sin ninguna referencia no hay aviso y simula", async () => {
    await escribir("10", "50.000");
    await enviar();
    expect(alerta()).toBeNull();
    expect(fetchFalso).toHaveBeenCalledTimes(1);
  });

  it("dentro del 20 % de la referencia de cierre simula directo", async () => {
    await escribir("10", "1.100", undefined, CON_CIERRE);
    await enviar();
    expect(alerta()).toBeNull();
    expect(fetchFalso).toHaveBeenCalledTimes(1);
  });
});

describe("Simular queda bloqueado mientras el aviso está a la vista", () => {
  it("con el aviso abierto el botón queda aria-disabled; sin aviso no", async () => {
    await escribir("10", "50.000", undefined, CON_CIERRE);
    expect(simular().getAttribute("aria-disabled")).toBeNull();
    await enviar();
    expect(alerta()).not.toBeNull();
    expect(simular().getAttribute("aria-disabled")).toBe("true");
  });

  it("ni el clic ni Enter (envío del formulario) envían ni reemplazan el aviso mientras está abierto", async () => {
    await escribir("10", "50.000", undefined, CON_CIERRE);
    await enviar();
    await pulsar(simular());
    await enviar();
    expect(fetchFalso).not.toHaveBeenCalled();
    expect(texto(alerta())).toContain(TEXTO_LEJOS_CIERRE);
  });

  it("«Seguir así» envía y «Corregir» desbloquea: Simular vuelve a quedar habilitado", async () => {
    await escribir("10", "50.000", undefined, CON_CIERRE);
    await enviar();
    await pulsar(botones()[0]!);
    expect(alerta()).toBeNull();
    expect(simular().getAttribute("aria-disabled")).toBeNull();
    await enviar();
    expect(alerta()).not.toBeNull();
    await pulsar(botones()[1]!);
    expect(fetchFalso).toHaveBeenCalledTimes(1);
    expect(alerta()).toBeNull();
  });
});

describe("Simular dice por qué está bloqueado y el foco vuelve a «Corregir»", () => {
  it("con el aviso abierto, Simular se describe con el texto del aviso (aria-describedby); sin aviso no lleva descripción", async () => {
    await escribir("10", "50.000", undefined, CON_CIERRE);
    expect(simular().getAttribute("aria-describedby")).toBeNull();
    await enviar();
    const ref = simular().getAttribute("aria-describedby");
    expect(ref).not.toBeNull();
    expect(texto(m.contenedor.querySelector(`[id="${ref}"]`))).toBe(TEXTO_LEJOS_CIERRE);
    expect(m.contenedor.querySelectorAll(`[id="${ref}"]`)).toHaveLength(1);
    await pulsar(botones()[0]!);
    expect(simular().getAttribute("aria-describedby")).toBeNull();
  });

  it("Enter (envío) con el aviso abierto, desde otro campo, devuelve el foco a «Corregir» y no envía", async () => {
    await escribir("10", "50.000", undefined, CON_CIERRE);
    await enviar();
    act(() => { control<HTMLInputElement>("sim-punta-compra").focus(); });
    expect(document.activeElement).toBe(control("sim-punta-compra"));
    await enviar();
    expect(fetchFalso).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(botones()[0]);
  });
});

describe("bordes del aviso", () => {
  it("exactamente 20 % de la referencia (1.200 sobre 1.000) simula sin aviso", async () => {
    await escribir("10", "1.200", "1.000");
    await enviar();
    expect(alerta()).toBeNull();
    expect(fetchFalso).toHaveBeenCalledTimes(1);
  });

  it("precio 0 con referencia: no avisa (de validar se ocupa el servidor) y se envía", async () => {
    await escribir("10", "0", "1.000");
    await enviar();
    expect(alerta()).toBeNull();
    expect(fetchFalso).toHaveBeenCalledTimes(1);
  });

  it("un cambio de la referencia con el aviso abierto (llega otro precio de trii) cierra el aviso", async () => {
    await escribir("10", "50.000", "1.000");
    await enviar();
    expect(alerta()).not.toBeNull();
    // Otro precio de trii, confirmado al salir del campo: la referencia cambia y el aviso ya no habla de lo que se ve.
    const actual = control<HTMLInputElement>("sim-precio-actual");
    await act(async () => { actual.focus(); });
    await act(async () => { actual.dispatchEvent(new FocusEvent("focusout", { bubbles: true })); });
    await cambiar(actual, "1.050");
    await act(async () => { actual.dispatchEvent(new FocusEvent("focusout", { bubbles: true })); });
    expect(alerta()).toBeNull();
  });

  it("Enter desde el campo de la punta con el aviso abierto no envía", async () => {
    await escribir("10", "50.000", undefined, CON_CIERRE);
    await enviar();
    await cambiar(control<HTMLInputElement>("sim-punta-compra"), "100.000");
    await enviar();
    expect(fetchFalso).not.toHaveBeenCalled();
    expect(texto(alerta())).toContain(TEXTO_LEJOS_CIERRE);
  });

  it("doble clic en «Seguir así» llama a fetch una sola vez", async () => {
    await escribir("10", "50.000", undefined, CON_CIERRE);
    await enviar();
    const seguir = botones()[1]!;
    await act(async () => { seguir.click(); seguir.click(); });
    expect(fetchFalso).toHaveBeenCalledTimes(1);
  });
});
