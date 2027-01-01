// @vitest-environment jsdom
/** La esfera de «Ahora» toma el nivel de los datos, también mientras piensa, corriendo o en pausa. */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { ESCENARIOS } from "@/app/vitrina/ejemplos.ficticio";
import { PantallaAhora } from "@/pantallas/ahora/PantallaAhora";
import type { EstadoAhora } from "@/pantallas/contrato/ahora";
import { type Animacion, avanzar, cambiarEstado, crearAnimacion, estaAsentada } from "@/pantallas/esfera/animacion";
import { crearPaleta } from "@/pantallas/esfera/paleta";
import { contextoDoble } from "../esfera/apoyo/contexto-doble";

const PALETA = crearPaleta();
const ROJO = `rgba(${PALETA.halo[27]},0)`;
const CALMA = `rgba(${PALETA.halo[0]},0)`;

let lienzo = contextoDoble();
let contenedor: HTMLDivElement;
let raiz: Root;
let reloj = 0;
const cuadros = new Map<number, FrameRequestCallback>();
let pedidos = 0;
const nada = () => undefined;
/** Milisegundos entre cuadros: lo más que la animación avanza de una vez. */
const MS = 50;
/** Cuadros que bastan para asentar cualquier cambio (pide 62 como mucho). Lo comprueba la primera prueba. */
const ASENTADA = 70;

beforeEach(() => {
  lienzo = contextoDoble();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  class Observador {
    observe = nada;
    disconnect = nada;
  }
  vi.stubGlobal("ResizeObserver", Observador);
  vi.stubGlobal("IntersectionObserver", Observador);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: nada, removeEventListener: nada }));
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => (cuadros.set((pedidos += 1), fn), pedidos));
  vi.stubGlobal("cancelAnimationFrame", (id: number) => void cuadros.delete(id));
  vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(400);
  vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(800);
  // jsdom no acomoda nada: el sitio libre de la esfera mide toda la ventana.
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({ top: 0, bottom: 800 } as DOMRect);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => lienzo.contexto) as never);
  montar();
});

afterEach(() => {
  // La pausa dura lo que la página: cada prueba la deja como la encontró.
  act(() => contenedor.querySelector<HTMLButtonElement>('[aria-label="Reanudar animación"]')?.click());
  act(() => raiz.unmount());
  cuadros.clear();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function montar() {
  contenedor = document.body.appendChild(document.createElement("div"));
  raiz = createRoot(contenedor);
}

const mostrar = (estado: EstadoAhora) =>
  act(() => raiz.render(createElement(PantallaAhora, { estado, onPreguntar: nada, onReintentar: nada, onCambiarParte: nada })));
const tocarPausa = () => act(() => contenedor.querySelector<HTMLButtonElement>("button[data-pausa]")!.click());
const halo = () => lienzo.degradados.at(-1)?.paradas[2]?.[1];

/** Corre lo suficiente para que cualquier transición se asiente. En pausa no hay cuadros que entregar. */
function asentar() {
  for (let i = 0; i < ASENTADA; i += 1) {
    const listos = [...cuadros.values()];
    cuadros.clear();
    lienzo.limpiar();
    reloj += MS;
    if (listos.length === 0) return;
    for (const fn of listos) fn(reloj);
  }
}

/** Lo último pintado, sin borrar lo anotado cuando la esfera está quieta. */
function color() {
  if (cuadros.size > 0) asentar();
  return halo();
}

/** Deja la página pausada y vuelve a montar: la pantalla siguiente nace quieta. */
function nacerEnPausa() {
  mostrar(ESCENARIOS.calma);
  tocarPausa();
  act(() => raiz.unmount());
  document.body.replaceChildren();
  lienzo = contextoDoble();
  montar();
}

describe("la espera de estas pruebas", () => {
  test("ASENTADA alcanza para cada cambio, uno detrás de otro", () => {
    const cambios = [["alerta"], ["calma"], ["pensando", true], ["pensando", false], ["alerta"], ["pensando", true], ["calma"]] as const;
    // El primer cuadro tras montar no avanza.
    const tras = (inicio: Animacion) =>
      Array.from({ length: ASENTADA - 1 }).reduce<Animacion>((actual) => avanzar(actual, MS / 1000), inicio);
    let animacion = crearAnimacion();

    for (const [estado, alerta] of cambios) {
      animacion = tras(cambiarEstado(animacion, estado, { alerta }));
      expect(estaAsentada(animacion), `${estado} ${alerta}`).toBe(true);
    }
  });
});

describe.each([false, true])("la esfera y la alerta mientras piensa (en pausa: %s)", (pausada) => {
  test("nace pensando en alerta: sale en color de alerta", () => {
    if (pausada) nacerEnPausa();

    mostrar(ESCENARIOS.pensando);

    expect(cuadros.size).toBe(pausada ? 0 : 1);
    expect(color()).toBe(ROJO);
  });

  test("en calma, pregunta y la alerta llega mientras piensa: cambia de color", () => {
    mostrar(ESCENARIOS.calma);
    if (pausada) tocarPausa();
    const pensando = ESCENARIOS.pensando as Extract<EstadoAhora, { tipo: "pensando" }>;
    const calma = ESCENARIOS.calma as Extract<EstadoAhora, { tipo: "listo" }>;
    mostrar({ ...pensando, datos: calma.datos });
    expect(color()).toBe(CALMA);

    mostrar(pensando);

    expect(color()).toBe(ROJO);
  });

  test("en alerta, pregunta y los datos vuelven a calma mientras piensa: deja el color de alerta", () => {
    mostrar(ESCENARIOS.alerta);
    if (pausada) tocarPausa();
    mostrar(ESCENARIOS.pensando);
    const calma = ESCENARIOS.calma as Extract<EstadoAhora, { tipo: "listo" }>;

    mostrar({ tipo: "pensando", pregunta: { origen: "escrita", texto: "¿Y ahora?" }, datos: calma.datos });

    expect(color()).toBe(CALMA);
  });
});

describe.each([false, true])("ida y vuelta en los dos órdenes (en pausa: %s)", (pausada) => {
  const { datos: enCalma } = ESCENARIOS.calma as Extract<EstadoAhora, { tipo: "listo" }>;
  const { datos: enAlerta, pregunta } = ESCENARIOS.pensando as Extract<EstadoAhora, { tipo: "pensando" }>;
  const calma: EstadoAhora = { tipo: "listo", datos: enCalma };
  const alerta: EstadoAhora = { tipo: "listo", datos: enAlerta };
  const pensandoEnCalma: EstadoAhora = { tipo: "pensando", pregunta, datos: enCalma };
  const pensandoEnAlerta: EstadoAhora = { tipo: "pensando", pregunta, datos: enAlerta };

  test.each<[string, readonly (readonly [EstadoAhora, string])[]]>([
    [
      "la alerta llega mientras piensa, se va mientras piensa y contesta en calma",
      [[calma, CALMA], [pensandoEnCalma, CALMA], [pensandoEnAlerta, ROJO], [pensandoEnCalma, CALMA], [calma, CALMA]],
    ],
    [
      "empieza a pensar con la alerta ya puesta, contesta en alerta y después vuelve a calma",
      [[alerta, ROJO], [pensandoEnAlerta, ROJO], [alerta, ROJO], [pensandoEnAlerta, ROJO], [calma, CALMA]],
    ],
  ])("%s", (_nombre, pasos) => {
    mostrar(pasos[0]![0]);
    if (pausada) tocarPausa();
    const vistos = pasos.map(([estado]) => (mostrar(estado), color()));

    expect(vistos).toEqual(pasos.map(([, esperado]) => esperado));
  });
});

describe("el dato opcional del aspecto", () => {
  const enAlerta = () => cambiarEstado(crearAnimacion(), "alerta");

  test("pensando sin el dato conserva el color que traía", () => {
    expect(cambiarEstado(crearAnimacion(), "pensando").metaS).toBe(0);
    expect(cambiarEstado(enAlerta(), "pensando").metaS).toBe(0.85);
    expect(cambiarEstado(enAlerta(), "pensando", {}).metaS).toBe(0.85);
  });

  test("pensando con el dato toma el nivel, con sus puntas", () => {
    const liso = cambiarEstado(crearAnimacion(), "calma", { tono: "tropiezo" });

    expect(cambiarEstado(liso, "pensando", { alerta: true })).toMatchObject({ metaS: 0.85, metaLiso: 0 });
    expect(cambiarEstado(enAlerta(), "pensando", { alerta: false })).toMatchObject({ metaS: 0, metaLiso: 0 });
  });

  test("fuera de «pensando» no cuenta: manda el estado", () => {
    expect(cambiarEstado(crearAnimacion(), "calma", { alerta: true }).metaS).toBe(0);
    expect(cambiarEstado(crearAnimacion(), "alerta", { alerta: false }).metaS).toBe(0.85);
  });
});
