// @vitest-environment jsdom
/** La pantalla con el controlador: «Salir», el 401 y que no quede nada en la página. */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { CASOS_DEL_CONTRATO, DATOS_ALERTA, DATOS_CALMA } from "@/app/vitrina/ejemplos.ficticio";
import { AhoraConectada } from "@/conexion/ahora/AhoraConectada";
import type { PuertosAhora } from "@/conexion/ahora/controlador";
import type { ServicioAhora } from "@/conexion/ahora/servicio";
import type { EstadoAhora } from "@/pantallas/contrato/ahora";

const inicial = { tipo: "datos", datos: DATOS_ALERTA } as const;
let contenedor: HTMLElement;
let raiz: Root;
let servicio: { [K in keyof ServicioAhora]: ReturnType<typeof vi.fn<ServicioAhora[K]>> };
let programadas: (() => void)[];
const alMinuto = () => programadas.splice(0).forEach((tarea) => tarea());
const alQuedarFuera = vi.fn();

const boton = (nombre: string) => [...contenedor.querySelectorAll("button")].find((b) => b.textContent === nombre);
const hacer = (algo: () => void) => act(async () => algo());

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined }));
  alQuedarFuera.mockReset();
  programadas = [];
  servicio = {
    cargar: vi.fn<ServicioAhora["cargar"]>(async () => ({ tipo: "fuera" })),
    preguntar: vi.fn<ServicioAhora["preguntar"]>(async () => ({ tipo: "fallo" })),
    salir: vi.fn<ServicioAhora["salir"]>(async () => true),
  };
  const puertos = (): PuertosAhora => ({
    servicio,
    reloj: { ahora: () => 0, programar: (_ms, fn) => (programadas.push(fn), () => undefined) },
    visibilidad: { visible: () => true, alCambiar: () => () => undefined },
    ventana: { alVolverLaRed: () => () => undefined, alRestaurar: () => () => undefined, alCongelar: () => () => undefined, abiertaHace: () => 0, avisarSalida: () => undefined, alSalirEnOtra: () => () => undefined },
  });
  contenedor = document.body.appendChild(document.createElement("div"));
  raiz = createRoot(contenedor);
  await hacer(() => raiz.render(createElement(AhoraConectada, { inicial, puertos, alQuedarFuera })));
});
afterEach(() => {
  act(() => raiz.unmount());
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const vacia = () => {
  expect(contenedor.textContent).toBe("Su sesión se cerró.Volver a entrar");
  expect(contenedor.querySelector("a")?.getAttribute("href")).toBe("/");
  expect(document.activeElement).toBe(contenedor.querySelector("h1"));
};

test("un 401 al actualizar borra los datos antes de ir a la entrada", async () => {
  alQuedarFuera.mockImplementation(vacia);
  expect(contenedor.textContent).toContain(DATOS_ALERTA.mensaje.texto);

  await hacer(() => alMinuto());

  vacia();
  expect(alQuedarFuera).toHaveBeenCalledTimes(1);
});

test("«Salir» cierra y borra los datos", async () => {
  await hacer(() => boton("Salir")!.click());

  expect(servicio.salir).toHaveBeenCalledTimes(1);
  vacia();
});

test("si no pudo salir lo avisa, y los datos siguen", async () => {
  servicio.salir.mockResolvedValue(false);
  const aviso = contenedor.querySelector('[role="alert"]')!;
  expect(aviso.textContent).toBe("");

  await hacer(() => boton("Salir")!.click());

  // Tampoco se sabe si sigue abierta: pudo perderse solo la respuesta.
  expect(aviso.textContent).toBe("No pude confirmar que la sesión se cerró. Toque «Salir» otra vez.");
  expect(contenedor.textContent).toContain(DATOS_ALERTA.mensaje.texto);
  expect(alQuedarFuera).not.toHaveBeenCalled();
});

test("mientras sale, se oye", async () => {
  servicio.salir.mockReturnValue(new Promise(() => undefined));
  const aviso = contenedor.querySelector('[role="alert"]')!;

  await hacer(() => boton("Salir")!.click());

  expect(aviso.textContent).toBe("Saliendo");
});

test("una pregunta fallida se ve como tal", async () => {
  await hacer(() => boton("¿A qué hora hablaron más?")!.click());

  expect(servicio.preguntar).toHaveBeenCalledWith("hora-pico");
  expect(contenedor.textContent).toContain("No pude responder su pregunta.");
});

test("al quitar la respuesta porque cambió el nivel, el foco sigue en lo que dice el agente", async () => {
  const { respuesta } = CASOS_DEL_CONTRATO.respuesta as Extract<EstadoAhora, { tipo: "listo" }>;
  servicio.preguntar.mockResolvedValue({ tipo: "bien", respuesta: respuesta!, carga: inicial });
  servicio.cargar.mockResolvedValue({ tipo: "bien", carga: { tipo: "datos", datos: { ...DATOS_CALMA, horas: DATOS_ALERTA.horas } } });
  await hacer(() => boton(DATOS_ALERTA.mensaje.opciones[0]!.texto)!.click());
  const contestada = contenedor.querySelector<HTMLElement>("[data-respuesta]")!;
  contestada.tabIndex = -1;
  contestada.focus();
  expect(document.activeElement).toBe(contestada);

  await hacer(() => alMinuto());

  expect(contenedor.textContent).toContain(DATOS_CALMA.mensaje.texto);
  expect(contenedor.querySelector("[data-respuesta]")).toBeNull();
  expect(document.activeElement).toBe(contenedor.querySelector("[data-dice]"));
});
