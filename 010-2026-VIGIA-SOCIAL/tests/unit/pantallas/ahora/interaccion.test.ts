// @vitest-environment jsdom
/** R12: tocar, escribir y enviar en la pantalla «Ahora», y a dónde va el foco. */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { CASOS_DEL_CONTRATO, DATOS_ALERTA, DATOS_CALMA, ESCENARIOS } from "@/app/vitrina/ejemplos.ficticio";
import { BarraDePartes } from "@/pantallas/ahora/BarraDePartes";
import { PantallaAhora } from "@/pantallas/ahora/PantallaAhora";
import type { EstadoAhora, LecturaAhora } from "@/pantallas/contrato/ahora";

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

const mostrar = (estado: EstadoAhora) => act(() => raiz.render(createElement(PantallaAhora, { estado, campoLibre: true, ...acciones })));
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

    tocar("¿A qué hora hablaron más?");

    expect(acciones.onPreguntar.mock.calls).toEqual([
      [{ origen: "opcion", opcionId: "hora-pico", texto: "¿A qué hora hablaron más?" }],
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

    tocar("¿A qué hora hablaron más?");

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
      `En alerta. ${DATOS_ALERTA.mensaje.texto} No pude responder su pregunta.`,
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

describe("el lector solo oye lo que cambia", () => {
  const pregunta = { origen: "escrita", texto: "¿Y ahora?" } as const;
  const region = () => contenedor.querySelector('[role="status"]')!.textContent;
  const alerta: EstadoAhora = { tipo: "listo", datos: DATOS_ALERTA };
  const actualizando: EstadoAhora = { tipo: "cargando", datos: DATOS_ALERTA };
  const falloAlActualizar: EstadoAhora = { tipo: "error", operacion: "cargar", datos: DATOS_ALERTA };
  const MENSAJE = `En alerta. ${DATOS_ALERTA.mensaje.texto}`;
  const FALLO = "En alerta. No pude actualizar la información.";
  const ACTUALIZANDO = "En alerta. Estoy actualizando la información.";
  /** Muestra cada estado y devuelve lo que la región fue diciendo: solo cuenta cuando su texto cambia. */
  const oido = (...estados: readonly EstadoAhora[]) => {
    const dicho: string[] = [];
    let antes = region();
    for (const estado of estados) {
      mostrar(estado);
      if (region() !== antes && region() !== "") dicho.push(region()!);
      antes = region();
    }
    return dicho;
  };

  test("otro objeto con el mismo contenido no se anuncia", () => {
    mostrar(alerta);

    expect(oido(structuredClone(alerta), structuredClone(alerta))).toEqual([]);
  });

  test("actualizar de fondo y volver con el mismo mensaje no anuncia nada", () => {
    mostrar(alerta);

    expect(oido(actualizando, structuredClone(alerta), actualizando, structuredClone(alerta))).toEqual([]);
  });

  test("si arranca actualizando, el mismo mensaje al terminar tampoco se anuncia", () => {
    mostrar(actualizando);

    expect(oido(alerta)).toEqual([]);
  });

  test("la alerta que llega se anuncia al terminar de actualizar", () => {
    mostrar(ESCENARIOS.calma);
    const calmaActualizando: EstadoAhora = { tipo: "cargando", datos: DATOS_CALMA };

    expect(oido(calmaActualizando, alerta)).toEqual([MENSAJE]);
  });

  test("el fallo al actualizar se anuncia una vez, y al recuperarse se oye el mensaje vigente", () => {
    mostrar(alerta);

    const dicho = oido(actualizando, falloAlActualizar, actualizando, structuredClone(falloAlActualizar), alerta);

    expect(dicho).toEqual([FALLO, MENSAJE]);
  });

  test("quien pide «Intentar otra vez» y vuelve a fallar lo oye de nuevo", () => {
    mostrar(alerta);
    mostrar(falloAlActualizar);

    tocar("Intentar otra vez");
    expect(region()).toBe("");

    expect(oido(actualizando, structuredClone(falloAlActualizar))).toEqual([ACTUALIZANDO, FALLO]);
  });

  test("el reintento pedido se anuncia, y el mismo mensaje al terminar también", () => {
    mostrar(alerta);
    mostrar(falloAlActualizar);
    tocar("Intentar otra vez");

    expect(oido(actualizando, structuredClone(actualizando), alerta)).toEqual([ACTUALIZANDO, MENSAJE]);
  });

  test("tras un reintento pedido, la siguiente actualización de fondo vuelve a ser silenciosa", () => {
    mostrar(alerta);
    mostrar(falloAlActualizar);
    tocar("Intentar otra vez");
    oido(actualizando, alerta);

    expect(oido(actualizando, structuredClone(alerta))).toEqual([]);
  });

  const conFrase = (texto: string) => ({ ...DATOS_ALERTA, mensaje: { ...DATOS_ALERTA.mensaje, id: texto, texto } });
  const NUEVA = "Ya son 30 menciones.";

  test.each<[string, (datos: typeof DATOS_ALERTA) => EstadoAhora, string]>([
    ["pensando", (datos) => ({ tipo: "pensando", pregunta, datos }), "Estoy revisando su pregunta."],
    ["el fallo de la pregunta", (datos) => ({ tipo: "error", operacion: "preguntar", pregunta, datos }), "No pude responder su pregunta."],
    ["el fallo al actualizar", (datos) => ({ tipo: "error", operacion: "cargar", datos }), "No pude actualizar la información."],
  ])("con %s, un mensaje nuevo se oye con su nivel, su frase y el aviso, una sola vez", (_nombre, estado, aviso) => {
    mostrar(alerta);
    mostrar(estado(DATOS_ALERTA));

    const dicho = oido(estado(conFrase(NUEVA)), structuredClone(estado(conFrase(NUEVA))));

    expect(dicho).toEqual([`En alerta. Ya son 30 menciones. ${aviso}`]);
  });

  test.each(["Ya está.", "¿Respondemos?", "¡Ojo!", "Sigue llegando\u2026"])(
    "una frase que ya cierra (%s) no lleva otro punto",
    (texto) => {
      mostrar(alerta);

      expect(oido({ tipo: "pensando", pregunta, datos: conFrase(texto) })).toEqual([
        `En alerta. ${texto} Estoy revisando su pregunta.`,
      ]);
    },
  );

  test("una frase sin punto final no se pega con el aviso", () => {
    mostrar(alerta);

    expect(oido({ tipo: "pensando", pregunta, datos: conFrase("Sin punto") })).toEqual([
      "En alerta. Sin punto. Estoy revisando su pregunta.",
    ]);
  });

  test("pensar y el fallo de la pregunta se anuncian", () => {
    mostrar(alerta);
    const fallo: EstadoAhora = { tipo: "error", operacion: "preguntar", pregunta, datos: DATOS_ALERTA };

    expect(oido({ tipo: "pensando", pregunta, datos: DATOS_ALERTA }, fallo)).toEqual([
      "En alerta. Estoy revisando su pregunta.",
      "En alerta. No pude responder su pregunta.",
    ]);
  });
});

describe("el candado se suelta por identidad del objeto `estado`", () => {
  test("repintar con el mismo objeto no lo suelta", () => {
    const estado = structuredClone(ESCENARIOS.alerta);
    mostrar(estado);
    tocar("¿A qué hora hablaron más?");

    mostrar(estado);
    tocar("¿A qué hora hablaron más?");

    expect(acciones.onPreguntar).toHaveBeenCalledTimes(1);
  });

  test("otro objeto lo suelta, aunque sea el mismo error otra vez", () => {
    mostrar(ESCENARIOS["error-pregunta"]);
    tocar("Intentar otra vez");

    mostrar(structuredClone(ESCENARIOS["error-pregunta"]));
    tocar("Intentar otra vez");

    expect(acciones.onReintentar).toHaveBeenCalledTimes(2);
  });
});

describe("el control enfocado desaparece sin que lo toquen", () => {
  test.each([
    ["«Intentar otra vez»", "error-carga", () => boton("Intentar otra vez"), "calma"],
    ["el campo", "calma", () => campo(), "sin-datos"],
    ["«Enviar»", "calma", () => boton("Enviar"), "error-carga"],
  ] as const)("%s: el foco pasa a «Lo que dice Vigía»", (_nombre, desde, control, hacia) => {
    mostrar(ESCENARIOS[desde]);
    act(() => control().focus());

    mostrar(ESCENARIOS[hacia]);

    expect(document.activeElement).toBe(bloqueDelMensaje());
  });
});

describe("doble toque, con un padre que tarda en cambiar el estado", () => {
  const veces = () => acciones.onPreguntar.mock.calls.length + acciones.onReintentar.mock.calls.length;

  test("dos toques en una opción preguntan una vez, y otra opción tampoco entra", () => {
    mostrar(ESCENARIOS.alerta);

    tocar("¿A qué hora hablaron más?");
    tocar("¿A qué hora hablaron más?");
    tocar("¿Qué le falta por leer?");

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

    tocar("¿A qué hora hablaron más?");

    expect(veces()).toBe(1);
  });

  test("se suelta al cambiar el estado, aunque después vuelva el mismo de antes", () => {
    mostrar(ESCENARIOS.alerta);
    tocar("¿A qué hora hablaron más?");
    mostrar(ESCENARIOS.pensando);
    mostrar(ESCENARIOS.alerta);

    tocar("¿A qué hora hablaron más?");

    expect(veces()).toBe(2);
  });
});

describe("si la acción lanza en el acto", () => {
  test.each([
    ["una opción", "alerta", () => tocar("¿A qué hora hablaron más?"), acciones.onPreguntar],
    ["«Intentar otra vez»", "error-pregunta", () => tocar("Intentar otra vez"), acciones.onReintentar],
    ["«Enviar»", "alerta", () => (escribir("¿Sigue?"), tocar("Enviar")), acciones.onPreguntar],
  ] as const)("con %s suelta el candado y el error sigue saliendo", (_nombre, desde, hacer, accion) => {
    const errores: unknown[] = [];
    const anotar = (evento: ErrorEvent) => {
      evento.preventDefault();
      errores.push(evento.error);
    };
    window.addEventListener("error", anotar);
    accion.mockImplementationOnce(() => {
      throw new Error("sin conexión inventada");
    });
    mostrar(ESCENARIOS[desde]);

    hacer();
    hacer();
    window.removeEventListener("error", anotar);

    expect(accion).toHaveBeenCalledTimes(2);
    expect(errores).toEqual([new Error("sin conexión inventada")]);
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

describe("la respuesta, para quien usa lector de pantalla", () => {
  const region = () => contenedor.querySelector('[role="status"]')!.textContent;
  const conRespuesta = CASOS_DEL_CONTRATO.respuesta as Extract<EstadoAhora, { tipo: "listo" }>;
  const TEXTO = "En calma. Entre las 9:00 y las 10:00: 21 menciones, 17 en contra.";

  test("se oye al llegar, y no se repite al actualizar de fondo", () => {
    mostrar({ tipo: "listo", datos: conRespuesta.datos });
    mostrar(conRespuesta);
    expect(region()).toBe(TEXTO);

    mostrar({ ...conRespuesta, tipo: "cargando" });
    mostrar({ ...conRespuesta });

    expect(region()).toBe(TEXTO);
  });

  test("la misma respuesta a otra pregunta sí es nueva", () => {
    mostrar(conRespuesta);
    expect(region()).toBe("");

    mostrar({ ...conRespuesta, respuesta: { ...conRespuesta.respuesta!, id: "r-otra" } });

    expect(region()).toBe(TEXTO);
  });

  test("si la respuesta llega con un mensaje nuevo, se oyen los dos", () => {
    mostrar(ESCENARIOS.alerta);
    mostrar(conRespuesta);

    expect(region()).toBe(`En calma. ${conRespuesta.datos.mensaje.texto} ${conRespuesta.respuesta!.texto}`);
  });

  test("al recuperarse de un fallo no repite la respuesta vieja: dice el mensaje", () => {
    mostrar(conRespuesta);
    mostrar({ ...conRespuesta, tipo: "error", operacion: "cargar" });
    expect(region()).toBe("En calma. No pude actualizar la información.");
    mostrar({ ...conRespuesta });

    expect(region()).toBe(`En calma. ${conRespuesta.datos.mensaje.texto}`);
  });

  test("un motivo que aparece se oye una vez; la hora de la última lectura, no", () => {
    const con = (lectura: LecturaAhora): EstadoAhora => ({ tipo: "listo", datos: { ...DATOS_ALERTA, lectura } });
    const ultima = { iso: "2027-01-15T14:25:00Z", etiqueta: "9:25" };
    mostrar(ESCENARIOS.alerta);
    mostrar(con({ tipo: "al_dia", ultima }));
    expect(region()).toBe("");

    mostrar(con({ tipo: "sin_conectar", ultima }));
    expect(region()).toBe("Su cuenta de X está desconectada.");
    mostrar(con({ tipo: "sin_conectar", ultima }));
    expect(region()).toBe("Su cuenta de X está desconectada.");
  });

  test("una alerta que llega con la respuesta a la vista se oye", () => {
    mostrar(conRespuesta);

    mostrar({ ...conRespuesta, datos: DATOS_ALERTA });

    expect(region()).toContain(DATOS_ALERTA.mensaje.texto);
  });
});

describe("la respuesta dice de cuándo es", () => {
  const conRespuesta = CASOS_DEL_CONTRATO.respuesta as Extract<EstadoAhora, { tipo: "listo" }>;

  test.each([
    ["15:21", "Respuesta de las 15:21"],
    ["1:05", "Respuesta de la 1:05"],
    ["ayer, 22:15", "Respuesta: ayer, 22:15"],
  ])("%s", (etiqueta, texto) => {
    const respuesta = { ...conRespuesta.respuesta!, calculada: { iso: "2027-01-15T20:21:00Z", etiqueta } };

    mostrar({ ...conRespuesta, respuesta });

    expect(contenedor.querySelector("[data-respuesta]")!.textContent).toContain(texto);
  });
});

describe("lo que cambia a cada rato", () => {
  const region = () => contenedor.querySelector('[role="status"]')!.textContent;
  const con = (texto: string, nivel: "calma" | "alerta"): EstadoAhora => ({
    tipo: "listo",
    datos: { ...DATOS_CALMA, mensaje: { ...DATOS_CALMA.mensaje, texto, nivel } },
  });

  test("si en la frase solo cambian las cifras no se repite; si cambia el nivel o lo que dice, sí", () => {
    mostrar(con("Hasta las 16:40 van 12 menciones, 3 en contra.", "calma"));
    mostrar(con("Hasta las 16:41 van 14 menciones, 3 en contra.", "calma"));
    expect(region()).toBe("");
    expect(contenedor.querySelector("[data-dice]")!.textContent).toContain("16:41");

    mostrar(con("Hasta las 16:42 van 15 menciones, 9 en contra.", "alerta"));
    expect(region()).toBe("En alerta. Hasta las 16:42 van 15 menciones, 9 en contra.");
    mostrar(con("Subieron las críticas.", "alerta"));
    expect(region()).toBe("En alerta. Subieron las críticas.");
  });

  test("otra mención de gravedad alta sí se dice", () => {
    mostrar(con("Hoy llegaron 2 menciones de gravedad alta, la última a las 11:20.", "calma"));
    mostrar(con("Hoy llegaron 3 menciones de gravedad alta, la última a las 11:40.", "calma"));

    expect(region()).toContain("3 menciones de gravedad alta");
  });

  test("al quitarse los datos por viejos se dice desde cuándo no hay noticias", () => {
    mostrar({ tipo: "error", operacion: "cargar", sinConexion: true, datos: DATOS_ALERTA });
    mostrar({ tipo: "error", operacion: "cargar", sinConexion: true, desde: { iso: "2026-01-15T19:25:00.000Z", etiqueta: "14:25" } });

    expect(region()).toBe("Sin conexión. Sin noticias desde las 14:25.");
  });
});
