// @vitest-environment jsdom
/** `nivel: null` es «no puedo decirlo»: la pantalla no puede poner «En calma» por omisión, ni a la vista ni al oído. */
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, test, vi } from "vitest";
import { DATOS_ALERTA, DATOS_CALMA } from "@/app/vitrina/ejemplos.ficticio";
import { PantallaAhora } from "@/pantallas/ahora/PantallaAhora";
import { ERROR_ACTUALIZAR } from "@/pantallas/ahora/textos";
import { anunciar, calcularVista } from "@/pantallas/ahora/vista";
import type { DatosAhora, EstadoAhora, PreguntaAhora } from "@/pantallas/contrato/ahora";
import type { EstadoEsfera } from "@/pantallas/esfera/tipos";
import { pintar } from "./apoyo";

const NIVEL_A_LA_VISTA = /En calma|En alerta/;
const PREGUNTA: PreguntaAhora = { origen: "escrita", texto: "¿Cómo voy?" };

const sinNivel = (datos: DatosAhora): DatosAhora => ({ ...datos, mensaje: { ...datos.mensaje, nivel: null } });
const datos = sinNivel(DATOS_CALMA);

const CASOS: readonly (readonly [string, EstadoAhora, EstadoEsfera])[] = [
  ["listo", { tipo: "listo", datos }, "calma"],
  ["actualizando", { tipo: "cargando", datos }, "calma"],
  ["pensando", { tipo: "pensando", pregunta: PREGUNTA, datos }, "pensando"],
  ["error al preguntar", { tipo: "error", operacion: "preguntar", pregunta: PREGUNTA, datos }, "calma"],
  ["error al actualizar", { tipo: "error", operacion: "cargar", datos }, "calma"],
];

describe.each(CASOS)("sin nivel, en %s", (_nombre, estado, esfera) => {
  test("la vista no tiene nivel ni etiqueta, y la esfera no toma ninguno", () => {
    expect(calcularVista(estado)).toMatchObject({ nivel: null, etiquetaNivel: null, esfera, conDatos: true });
  });

  test("no dice ningún nivel, ni a la vista ni al lector de pantalla, y no lleva data-nivel", () => {
    const html = pintar(estado);

    expect(html).toContain(datos.mensaje.texto);
    expect(html).not.toMatch(NIVEL_A_LA_VISTA);
    expect(html).not.toContain("data-nivel");
    expect(anunciar(calcularVista(estado))).not.toMatch(NIVEL_A_LA_VISTA);
  });
});

describe("la región de estado, al perder el nivel", () => {
  afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const listo = (d: DatosAhora): EstadoAhora => ({ tipo: "listo", datos: d });

  test.each<[string, EstadoAhora, string]>([
    ["con el mismo mensaje", listo(sinNivel(DATOS_ALERTA)), DATOS_ALERTA.mensaje.texto],
    ["con otro mensaje", listo(datos), datos.mensaje.texto],
    [
      "con otro mensaje y la carga fallida",
      { tipo: "error", operacion: "cargar", datos },
      `${datos.mensaje.texto} ${ERROR_ACTUALIZAR}`,
    ],
  ])("%s anuncia la frase sin nivel", (_nombre, despues, anunciado) => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    const contenedor = document.body.appendChild(document.createElement("div"));
    const raiz = createRoot(contenedor);
    const nada = () => undefined;
    const mostrar = (estado: EstadoAhora) =>
      act(() => raiz.render(createElement(PantallaAhora, { estado, onPreguntar: nada, onReintentar: nada, onCambiarParte: nada })));

    mostrar({ tipo: "listo", datos: DATOS_ALERTA });
    mostrar(despues);

    expect(contenedor.querySelector('[role="status"]')?.textContent).toBe(anunciado);
    act(() => raiz.unmount());
  });
});
