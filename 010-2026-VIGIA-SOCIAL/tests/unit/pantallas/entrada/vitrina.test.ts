// @vitest-environment jsdom
/** E9: la vitrina elige la variante con listas cerradas y simula que el equipo acierta o falla. */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { elegirEscenario, VARIANTES } from "@/app/vitrina/entrada/escenarios.ficticio";
import { RETRASO_RESPUESTA_MS, VitrinaEntrada } from "@/app/vitrina/entrada/VitrinaEntrada";

const PRIMERA = { tipo: "primera", esperando: false };
const SIN_MOTIVO = { tipo: "sesion_cerrada", esperando: false };

describe("parámetros de la dirección", () => {
  test("sin parámetros: primera vez, en celular y sin falla", () => {
    expect(elegirEscenario({})).toEqual({ estado: PRIMERA, equipo: "celular", falla: false });
  });

  test.each(["no_existe", "", "PRIMERA", "toString", "__proto__", "constructor", ["entrar", "entrar"]])(
    "estado=%j cae en la primera vez",
    (estado) => {
      expect(elegirEscenario({ estado }).estado).toEqual(PRIMERA);
    },
  );

  test.each([
    ["computador", "computador"],
    ["tableta", "celular"],
    [["computador", "computador"], "celular"],
  ] as const)("equipo=%j se lee como %s", (equipo, esperado) => {
    expect(elegirEscenario({ equipo }).equipo).toBe(esperado);
  });

  test("solo «falla» exacto hace fallar la simulación", () => {
    expect(elegirEscenario({ resultado: "falla" }).falla).toBe(true);
    expect(elegirEscenario({ resultado: "si" }).falla).toBe(false);
  });

  test.each(["revocada", "baja", "otro", "Inactividad", "", ["inactividad", "inactividad"]])(
    "motivo=%j se trata como sin motivo, aun con leyendo",
    (motivo) => {
      expect(elegirEscenario({ estado: "sesion_cerrada", motivo, leyendo: "1" }).estado).toStrictEqual(SIN_MOTIVO);
    },
  );

  test("la inactividad admite decir que sigue leyendo", () => {
    const base = { estado: "sesion_cerrada", motivo: "inactividad" };

    expect(elegirEscenario(base).estado).toEqual({ ...SIN_MOTIVO, motivo: "inactividad", leyendo: false });
    expect(elegirEscenario({ ...base, leyendo: "1" }).estado).toHaveProperty("leyendo", true);
  });

  test("espera=1 solo enciende la espera donde existe", () => {
    expect(elegirEscenario({ estado: "entrar", espera: "1" }).estado).toEqual({ tipo: "entrar", esperando: true });
    expect(elegirEscenario({ estado: "celular_perdido", espera: "1" }).estado).toEqual({ tipo: "celular_perdido" });
  });

  test.each(["registrado", "sin_conexion", "no_responde", "ya_registrado", "sin_cliente", "varios_clientes", "registro_incierto"])("espera=1 deja ver la espera de %s", (estado) => {
    expect(elegirEscenario({ estado, espera: "1" }).estado).toEqual({ tipo: estado, esperando: true });
  });

  test("hay una variante por cada pantalla y por cada caso de la sesión cerrada", () => {
    const vistas = VARIANTES.map((v) => elegirEscenario(v.parametros).estado);

    expect(new Set(vistas.map((e) => e.tipo)).size).toBe(18);
    expect(new Set(vistas.map((e) => JSON.stringify(e))).size).toBe(VARIANTES.length);
    expect(VARIANTES).toHaveLength(20);
  });
});

describe("simulación", () => {
  let contenedor: HTMLDivElement;
  let raiz: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    // La esfera se monta de verdad; sin lienzo en jsdom queda inerte.
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    contenedor = document.body.appendChild(document.createElement("div"));
    raiz = createRoot(contenedor);
  });

  afterEach(() => {
    act(() => raiz.unmount());
    document.body.replaceChildren();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  const abrir = (parametros: Parameters<typeof elegirEscenario>[0]) =>
    act(() => raiz.render(createElement(VitrinaEntrada, elegirEscenario(parametros))));
  const titulo = () => contenedor.querySelector("h1")!.textContent;
  const botones = () => [...contenedor.querySelectorAll<HTMLButtonElement>("button:not([data-pausa])")];
  const tocar = (nombre: string) => act(() => botones().find((b) => b.textContent === nombre)!.click());
  const esperar = (ms = RETRASO_RESPUESTA_MS) => act(() => vi.advanceTimersByTime(ms));
  const apagados = () => botones().every((b) => b.getAttribute("aria-disabled") === "true");

  test.each([
    ["primera", "Registrar este celular", undefined, "Listo. Este celular ya abre Vigía."],
    ["primera", "Registrar este celular", "falla", "No se registró el celular."],
    ["entrar", "Entrar con mi cara o huella", undefined, "Es usted. Un momento."],
    ["entrar", "Entrar con mi cara o huella", "falla", "No pude confirmar que es usted."],
    ["sesion_cerrada", "Entrar con mi cara o huella", undefined, "Es usted. Un momento."],
    ["registrado", "Entrar", undefined, "Es usted. Un momento."],
    ["sin_conexion", "Intentar de nuevo", undefined, "Soy Vigía. Cuido lo que dicen de usted."],
    ["sin_conexion", "Intentar de nuevo", "falla", "No tengo conexión."],
    ["no_responde", "Intentar de nuevo", undefined, "Soy Vigía. Cuido lo que dicen de usted."],
    ["ya_registrado", "Entrar con mi cara o huella", undefined, "Es usted. Un momento."],
    ["registro_incierto", "Entrar con mi cara o huella", undefined, "Es usted. Un momento."],
    ["sin_cliente", "Salir", undefined, "Soy Vigía. Cuido lo que dicen de usted."],
    ["varios_clientes", "Salir", undefined, "Soy Vigía. Cuido lo que dicen de usted."],
  ])("%s · %s (%s) pasa por la espera y llega a «%s»", (estado, nombre, resultado, final) => {
    abrir({ estado, resultado });
    const antes = titulo();

    tocar(nombre);
    esperar(RETRASO_RESPUESTA_MS - 1);
    expect([titulo(), apagados()]).toEqual([antes, true]);

    esperar(1);
    expect(titulo()).toBe(final);
  });

  const region = () => contenedor.querySelector('[role="status"]')!.textContent;

  test.each([
    ["primera", "Registrar este celular", "Esperando a su equipo."],
    ["entrar", "Entrar con mi cara o huella", "Esperando a su equipo."],
    ["sin_cliente", "Salir", ""],
  ])("%s · %s: la espera se anuncia «%s»", (estado, nombre, dicho) => {
    abrir({ estado });

    tocar(nombre);

    expect(region()).toBe(dicho);
  });

  test("fallar dos veces seguidas vuelve a la misma pantalla, ya sin espera", () => {
    abrir({ estado: "entrada_fallida", resultado: "falla" });

    tocar("Intentar de nuevo");
    expect(apagados()).toBe(true);
    esperar();

    expect([titulo(), apagados()]).toEqual(["No pude confirmar que es usted.", false]);
  });

  test.each([
    ["primera", "¿Qué guarda Vigía?", "Su cara y su huella no salen de su celular."],
    ["entrar", "Perdí mi celular", "Llame a IDC. Lo resolvemos con usted."],
    ["celular_perdido", "Volver", "Soy Vigía. Cuido lo que dicen de usted."],
  ])("%s · %s lleva de inmediato a «%s»", (estado, nombre, final) => {
    abrir({ estado });

    tocar(nombre);

    expect(titulo()).toBe(final);
  });

  test("un motivo inventado en la dirección no se pinta", () => {
    abrir({ estado: "sesion_cerrada", motivo: "revocada" });

    expect(contenedor.textContent).not.toContain("revocada");
    expect(contenedor.textContent).toContain("Entre otra vez para seguir.");
  });

  test("al desmontar se cancela la respuesta pendiente", () => {
    abrir({ estado: "entrar" });
    tocar("Entrar con mi cara o huella");
    expect(vi.getTimerCount()).toBe(1);

    act(() => raiz.unmount());

    expect(vi.getTimerCount()).toBe(0);
  });
});
