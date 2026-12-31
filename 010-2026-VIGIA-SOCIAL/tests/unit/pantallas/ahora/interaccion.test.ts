// @vitest-environment jsdom
/** R12: tocar, escribir y enviar en la pantalla «Ahora», y a dónde va el foco. */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { DATOS_ALERTA, ESCENARIOS } from "@/app/vitrina/ejemplos.ficticio";
import { BarraDePartes } from "@/pantallas/ahora/BarraDePartes";
import { PantallaAhora } from "@/pantallas/ahora/PantallaAhora";
import type { EstadoAhora } from "@/pantallas/contrato/ahora";

let contenedor: HTMLDivElement;
let raiz: Root;
const acciones = { onPreguntar: vi.fn(), onReintentar: vi.fn(), onCambiarParte: vi.fn() };

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  // La esfera se monta de verdad; sin lienzo en jsdom queda inerte. Sus pruebas están en ../esfera/.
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
  Object.values(acciones).forEach((accion) => accion.mockReset());
});

const mostrar = (estado: EstadoAhora) => act(() => raiz.render(createElement(PantallaAhora, { estado, ...acciones })));
const campo = () => contenedor.querySelector("input")!;
const bloqueDelMensaje = () => contenedor.querySelector("[data-dice]");

function boton(nombre: string): HTMLButtonElement {
  const botones = [...contenedor.querySelectorAll("button")];
  return botones.find((b) => (b.getAttribute("aria-label") ?? b.textContent) === nombre)!;
}

const tocar = (nombre: string) => act(() => boton(nombre).click());

/** React solo se entera de lo escrito si el valor entra por el `setter` nativo y después llega `input`. */
function escribir(texto: string) {
  const asignar = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    asignar.call(campo(), texto);
    campo().dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("elegir una opción", () => {
  test("pregunta una vez con su id y pasa el foco a lo que dice el agente", () => {
    mostrar(ESCENARIOS.alerta);

    tocar("¿Qué puedo decir?");

    expect(acciones.onPreguntar.mock.calls).toEqual([
      [{ origen: "opcion", opcionId: "o-digo", texto: "¿Qué puedo decir?" }],
    ]);
    expect(document.activeElement).toBe(bloqueDelMensaje());
  });
});

describe("escribir y enviar", () => {
  test("lo escrito se ve en el campo", () => {
    mostrar(ESCENARIOS.calma);

    escribir("¿Qué pasó hoy?");

    expect(campo().value).toBe("¿Qué pasó hoy?");
  });

  test("entrega la pregunta recortada, limpia el campo y no recarga la página", () => {
    let evitado: boolean | null = null;
    const mirar = (evento: Event) => void (evitado = evento.defaultPrevented);
    document.addEventListener("submit", mirar);
    mostrar(ESCENARIOS.calma);
    escribir("  ¿Qué pasó hoy?  ");

    tocar("Enviar");

    document.removeEventListener("submit", mirar);
    expect(acciones.onPreguntar.mock.calls).toEqual([[{ origen: "escrita", texto: "¿Qué pasó hoy?" }]]);
    expect(campo().value).toBe("");
    expect(evitado).toBe(true);
  });

  test.each(["", "    "])("vacío (%j) no pregunta nada", (texto) => {
    mostrar(ESCENARIOS.calma);
    escribir(texto);

    tocar("Enviar");

    expect(acciones.onPreguntar).not.toHaveBeenCalled();
    expect(campo().value).toBe(texto);
  });
});

describe("mientras piensa", () => {
  test("una opción tocada no vuelve a preguntar", () => {
    mostrar(ESCENARIOS.pensando);

    tocar("¿Qué puedo decir?");

    expect(acciones.onPreguntar).not.toHaveBeenCalled();
  });

  test("enviar no pregunta, y el campo conserva lo escrito y el foco", () => {
    mostrar(ESCENARIOS.alerta);
    escribir("Otra pregunta");
    act(() => campo().focus());

    mostrar(ESCENARIOS.pensando);
    tocar("Enviar");

    expect(acciones.onPreguntar).not.toHaveBeenCalled();
    expect(campo().value).toBe("Otra pregunta");
    expect(document.activeElement).toBe(campo());
    expect([campo().disabled, campo().readOnly]).toEqual([false, true]);
  });
});

describe("intentar otra vez", () => {
  test.each(["error-carga", "error-pregunta"] as const)(
    "en %s reintenta una vez y el foco queda en lo que dice el agente",
    (nombre) => {
      mostrar(ESCENARIOS[nombre]);

      tocar("Intentar otra vez");
      mostrar({ tipo: "listo", datos: DATOS_ALERTA });

      expect(acciones.onReintentar).toHaveBeenCalledTimes(1);
      expect(acciones.onPreguntar).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(bloqueDelMensaje());
    },
  );
});

describe("anuncio para el lector de pantalla", () => {
  const pregunta = { origen: "escrita", texto: "¿Y ahora?" } as const;

  test("se monta vacío y desde el primer cambio dice lo que pasa, siempre en el mismo nodo", () => {
    mostrar({ tipo: "cargando" });
    const region = contenedor.querySelector('[role="status"]')!;
    expect(region.textContent).toBe("");
    const dichos: string[] = [];
    const pasos: readonly EstadoAhora[] = [
      { tipo: "listo", datos: DATOS_ALERTA },
      { tipo: "pensando", pregunta, datos: DATOS_ALERTA },
      { tipo: "listo", datos: { ...DATOS_ALERTA, mensaje: { ...DATOS_ALERTA.mensaje, id: "m-2", texto: "Ya revisé." } } },
      { tipo: "error", operacion: "preguntar", pregunta, datos: DATOS_ALERTA },
    ];

    for (const paso of pasos) {
      mostrar(paso);
      expect(contenedor.querySelectorAll('[role="status"]')).toHaveLength(1);
      expect(contenedor.querySelector('[role="status"]')).toBe(region);
      dichos.push(region.textContent!);
    }

    expect(dichos).toEqual([
      expect.stringContaining("En alerta. Subieron las críticas"),
      "En alerta. Estoy revisando su pregunta.",
      "En alerta. Ya revisé.",
      "En alerta. No pude responder su pregunta.",
    ]);
  });

  test("volver al primer estado también se anuncia, y repetir el mismo no cambia nada", () => {
    mostrar(ESCENARIOS.alerta);
    mostrar(ESCENARIOS.alerta);
    const region = contenedor.querySelector('[role="status"]')!;
    expect(region.textContent).toBe("");

    mostrar(ESCENARIOS.pensando);
    mostrar(ESCENARIOS.alerta);

    expect(region.textContent).toContain("En alerta. Subieron las críticas");
  });
});

describe("doble toque, con un padre que tarda en cambiar el estado", () => {
  const veces = () => acciones.onPreguntar.mock.calls.length + acciones.onReintentar.mock.calls.length;

  test("dos toques en una opción preguntan una vez, y otra opción tampoco entra", () => {
    mostrar(ESCENARIOS.alerta);

    tocar("¿Qué puedo decir?");
    tocar("¿Qué puedo decir?");
    tocar("¿Desde cuándo pasa?");

    expect(veces()).toBe(1);
  });

  test("tras enviar, un segundo envío no sale y lo escrito se conserva", () => {
    mostrar(ESCENARIOS.alerta);
    escribir("Primera");
    tocar("Enviar");
    escribir("Segunda");

    tocar("Enviar");

    expect(veces()).toBe(1);
    expect(campo().value).toBe("Segunda");
  });

  test("dos toques en «Intentar otra vez» reintentan una vez", () => {
    mostrar(ESCENARIOS["error-pregunta"]);

    tocar("Intentar otra vez");
    tocar("Intentar otra vez");

    expect(veces()).toBe(1);
  });

  test("un envío vacío no deja nada bloqueado", () => {
    mostrar(ESCENARIOS.alerta);
    tocar("Enviar");

    tocar("¿Qué puedo decir?");

    expect(veces()).toBe(1);
  });

  test("se suelta al cambiar el estado, aunque después vuelva el mismo de antes", () => {
    mostrar(ESCENARIOS.alerta);
    tocar("¿Qué puedo decir?");
    mostrar(ESCENARIOS.pensando);
    mostrar(ESCENARIOS.alerta);

    tocar("¿Qué puedo decir?");

    expect(veces()).toBe(2);
  });
});

describe("foco cuando llegan opciones nuevas", () => {
  const conOpciones = (mensajeId: string, ids: readonly string[]): EstadoAhora => {
    const [a, b] = ids.map((id) => ({ id, texto: `Opción ${id}` }));
    const opciones = a && b ? ([a, b] as const) : a ? ([a] as const) : ([] as const);
    return { tipo: "listo", datos: { ...DATOS_ALERTA, mensaje: { ...DATOS_ALERTA.mensaje, id: mensajeId, opciones } } };
  };

  test.each([[["c", "d"]], [[]]])("si desaparece la opción enfocada (%j), pasa a lo que dice el agente", (ids) => {
    mostrar(conOpciones("m-1", ["a", "b"]));
    act(() => boton("Opción b").focus());

    mostrar(conOpciones("m-2", ids));

    expect(document.activeElement).toBe(bloqueDelMensaje());
  });

  test("si la opción enfocada sigue, el foco no se mueve", () => {
    mostrar(conOpciones("m-1", ["a", "b"]));
    act(() => boton("Opción b").focus());

    mostrar(conOpciones("m-2", ["b", "c"]));

    expect(document.activeElement).toBe(boton("Opción b"));
  });

  test("si el foco estaba en otro lugar, no se mueve", () => {
    mostrar(conOpciones("m-1", ["a", "b"]));
    act(() => campo().focus());

    mostrar(conOpciones("m-2", ["c", "d"]));

    expect(document.activeElement).toBe(campo());
  });

  test("sin foco en la pantalla, unas opciones nuevas no se lo llevan", () => {
    mostrar(conOpciones("m-1", ["a", "b"]));

    mostrar(conOpciones("m-2", ["c", "d"]));

    expect(document.activeElement).toBe(document.body);
  });
});

describe("barra de partes", () => {
  test("tocar otra parte avisa cuál", () => {
    const partes = [
      { id: "uno", texto: "Parte uno" },
      { id: "dos", texto: "Parte dos" },
    ];
    const onCambiar = vi.fn();
    act(() => raiz.render(createElement(BarraDePartes, { partes, actual: "dos", onCambiar })));

    tocar("Parte uno");

    expect(onCambiar.mock.calls).toEqual([["uno"]]);
  });
});
