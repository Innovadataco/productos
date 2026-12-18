// @vitest-environment jsdom
// E3b (a) · A5 · la zona [data-decision] con las siete señales (senales-v3), por DOM: el aviso de la 5 a la vista («Precio:» en negrita, en rojo), la línea de «Ver detalle» de la 5 («Historia:» en negrita
// y el texto entero), la 7 con el sufijo de la banda, la lista de detalle con siete señales en su orden, y «Sin avisos» con las cuatro con umbral. No agrega elementos a Decision.tsx: usa los de siempre
// (`strong`, la clase `aviso`), así que el contraste y el corte a 375 px son los de los avisos que ya existen (lo verifica el e2e). No usa localStorage. Datos ficticios (FICTA, 2027).
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Decision } from "@/app/operar/decision/Decision";
import { aVistaDecision } from "@/app/operar/decision/vista";
import { aVistaSenales } from "@/app/operar/decision/vista-senales";
import type { SenalesDueno } from "@/operar/guardadas/dto-dueno";
import { montar, texto, type Montaje } from "../../graficas/dom";
import { compra } from "./apoyo/calculos.ficticio";
import { conSenal } from "./apoyo/senales.ficticio";
import { historiaAvisoMaximo, historiaInsuficiente, historiaSobreMaximo, LISTA_V3_CON_TABLA, puntasV3Aviso, puntasV3SinAviso, senalesDuenoV3 } from "./apoyo/senales-v3.ficticio";

let m: Montaje;
beforeEach(() => { m = montar(); });
afterEach(() => { m.desmontar(); });

type R = Parameters<typeof aVistaDecision>[0];
const pintar = (r: R, s: SenalesDueno | null) => m.pintar(createElement(Decision, { decision: aVistaDecision(r, s), senales: aVistaSenales(s) }));
const zona = () => m.contenedor.querySelector<HTMLElement>("[data-decision]")!;
const detalle = () => zona().querySelector<HTMLDetailsElement>("details[data-plegado='calculo']")!;
const avisosVista = () => [...zona().querySelectorAll<HTMLElement>("[data-avisos] [data-aviso]")];
const li = (clave: string) => detalle().querySelector<HTMLElement>(`li[data-senal='${clave}']`)!;
const conTabla = (...nuevas: Parameters<typeof conSenal>[1][]) => senalesDuenoV3(nuevas.reduce((lista, n) => conSenal(lista, n), LISTA_V3_CON_TABLA));

describe("la 5 a la vista y en «Ver detalle»", () => {
  it("el aviso de la 5 es una línea fuera de todo plegado, en rojo, con «Precio:» en negrita al comienzo", async () => {
    await pintar(compra(), conTabla(historiaAvisoMaximo()));
    expect(avisosVista().map((a) => a.getAttribute("data-aviso"))).toEqual(["historia"]);
    const a = avisosVista()[0]!;
    expect(a.closest("details")).toBeNull();
    expect(a.classList.contains("aviso")).toBe(true);
    expect(texto(a.querySelector("strong"))).toBe("Precio:");
    expect(texto(a)).toBe("Precio: a 2,5 % del máximo del año");
  });
  it("sobre el máximo: «Precio: sobre el máximo del año»", async () => {
    await pintar(compra(), conTabla(historiaSobreMaximo()));
    expect(texto(avisosVista()[0])).toBe("Precio: sobre el máximo del año");
  });
  it("«Ver detalle» trae siete líneas, en el orden de la v3, con la 5 entre la ganancia real y la tendencia", async () => {
    await pintar(compra(), conTabla(historiaAvisoMaximo()));
    expect([...detalle().querySelectorAll("li[data-senal]")].map((x) => x.getAttribute("data-senal"))).toEqual(["dividendo", "comision", "no-perder", "ganancia-real", "historia", "tendencia", "puntas"]);
  });
  it("la línea de la 5 con aviso: rojo, «Historia:» en negrita y el detalle entero (las medias, solo aquí)", async () => {
    await pintar(compra(), conTabla(historiaAvisoMaximo()));
    const l = li("historia");
    expect(l.getAttribute("data-estado")).toBe("AVISO");
    expect(l.hasAttribute("data-aviso")).toBe(true);
    expect(l.classList.contains("aviso")).toBe(true);
    expect(texto(l.querySelector("strong"))).toBe("Historia:");
    expect(texto(l)).toBe("Historia: máximo de 52 semanas $ 16.900, mínimo $ 12.100; el precio de la orden está a 2,5 % del máximo y a 31 % del mínimo · 231 cierres · media de 50 $ 15.200, media de 200 $ 14.800 · avisa a menos de 10 %");
    expect(texto(avisosVista()[0])).not.toMatch(/media/);
  });
  it("la línea de la 5 sin aviso: sin rojo ni negrita, con las medias, y no hay aviso a la vista", async () => {
    await pintar(compra(), senalesDuenoV3());
    expect(li("historia").getAttribute("data-estado")).toBe("SIN_AVISO");
    expect(li("historia").classList.contains("aviso")).toBe(false);
    expect(li("historia").querySelector("strong")).toBeNull();
    expect(texto(li("historia"))).toContain("media de 50 $ 15.200, media de 200 $ 14.800");
    expect(zona().querySelectorAll("[data-avisos], [data-aviso], .aviso")).toHaveLength(0);
  });
  it("sin dato por historia insuficiente: la línea de la 5 dice «sin dato» y el final del detalle, 200 cierres en 365 días", async () => {
    await pintar(compra(), conTabla(historiaInsuficiente()));
    expect(texto(li("historia"))).toBe("Historia: sin dato · avisa a menos de 10 %");
    expect(texto(zona())).toContain("Sin dato: historia, historia insuficiente: menos de 200 cierres en 365 días");
  });
});

describe("la 7 con la banda y «Sin avisos»", () => {
  it("SIN_PRECIO_TRII: la línea de la 7 y su aviso terminan con « · sin precio de trii: no se revisó la banda»", async () => {
    await pintar(compra(), conTabla(puntasV3Aviso("SIN_PRECIO_TRII")));
    expect(texto(avisosVista()[0])).toBe("Puntas: compra $ 1.295, venta $ 1.330, diferencia $ 35 (2,67 %); pasa del 2 % · sin precio de trii: no se revisó la banda");
    expect(texto(li("puntas"))).toBe(texto(avisosVista()[0]));
    expect(texto(li("puntas").querySelector("strong"))).toBe("Puntas:");
  });
  it("banda REVISADA: nada extra", async () => {
    await pintar(compra(), conTabla(puntasV3SinAviso("REVISADA")));
    expect(texto(li("puntas"))).toBe("Puntas: compra $ 1.295, venta $ 1.305, diferencia $ 10 (0,77 %) · avisa sobre 2 %");
    expect(texto(zona())).not.toContain("sin precio de trii");
  });
  it("con las cuatro con umbral miradas y ninguna en aviso: «Sin avisos», una sola vez", async () => {
    await pintar(compra(), senalesDuenoV3());
    expect(zona().querySelectorAll("[data-sin-avisos]")).toHaveLength(1);
    expect(texto(zona().querySelector("[data-sin-avisos]"))).toBe("Sin avisos");
  });
  it("con la 5 sin dato: «Sin avisos · sin dato: historia» (nunca «Sin avisos» a secas)", async () => {
    await pintar(compra(), conTabla(historiaInsuficiente()));
    expect(texto(zona().querySelector("[data-sin-avisos]"))).toBe("Sin avisos · sin dato: historia");
  });
});
