// @vitest-environment jsdom
/** E7 y E8: tocar, esperar y a dónde va el foco. Todo dato es inventado. */
import { act, createElement, type ReactNode, StrictMode, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { EstadoEntrada } from "@/pantallas/entrada/contrato";
import { PantallaEntrada } from "@/pantallas/entrada/PantallaEntrada";

const motor = vi.hoisted(() => ({ montar: vi.fn(), cambiar: vi.fn(), desmontar: vi.fn() }));
// El motor se cambia por un doble para ver qué le pide la pantalla; sus pruebas están en ../esfera/.
vi.mock("@/pantallas/esfera/motor", () => ({
  montarEsfera: () => {
    motor.montar();
    return { cambiar: motor.cambiar, fijarQuieta: vi.fn(), desmontar: motor.desmontar };
  },
}));
vi.mock("@/pantallas/esfera/entorno-navegador", () => ({ crearEntornoNavegador: () => ({}) }));

let contenedor: HTMLDivElement;
let raiz: Root;
const acciones = {
  onRegistrar: vi.fn(),
  onEntrar: vi.fn(),
  onContinuar: vi.fn(),
  onReintentar: vi.fn(),
  onSalir: vi.fn(),
  onIr: vi.fn(),
};

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  contenedor = document.body.appendChild(document.createElement("div"));
  raiz = createRoot(contenedor);
});

afterEach(() => {
  act(() => raiz.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

const pantalla = (estado: EstadoEntrada) => createElement(PantallaEntrada, { estado, equipo: "celular", ...acciones });
const pintar = (nodo: ReactNode) => act(() => raiz.render(nodo));
const mostrar = (estado: EstadoEntrada) => pintar(pantalla(estado));
const titulo = () => contenedor.querySelector("h1")!;
const botones = () => [...contenedor.querySelectorAll<HTMLButtonElement>("button:not([data-pausa])")];
const boton = (nombre: string) => botones().find((b) => b.textContent === nombre)!;
const tocar = (nombre: string) =>
  act(() => {
    boton(nombre).focus();
    boton(nombre).click();
  });
const llamadas = () => Object.entries(acciones).flatMap(([nombre, f]) => f.mock.calls.map((args) => [nombre, ...args]));

const quieta = { esperando: false } as const;

describe("cada botón llama una vez a lo suyo", () => {
  test.each<readonly [EstadoEntrada, string, readonly string[]]>([
    [{ tipo: "primera", ...quieta }, "Registrar este celular", ["onRegistrar"]],
    [{ tipo: "primera", ...quieta }, "¿Qué guarda Vigía?", ["onIr", "que_guarda"]],
    [{ tipo: "que_guarda", ...quieta }, "Registrar este celular", ["onRegistrar"]],
    [{ tipo: "que_guarda", ...quieta }, "Volver", ["onIr", "primera"]],
    [{ tipo: "registrado", ...quieta }, "Entrar", ["onContinuar"]],
    [{ tipo: "registro_fallido", ...quieta }, "Intentar de nuevo", ["onRegistrar"]],
    [{ tipo: "enlace_no_sirve" }, "Ya tengo este celular registrado", ["onIr", "entrar"]],
    [{ tipo: "entrar", ...quieta }, "Entrar con mi cara o huella", ["onEntrar"]],
    [{ tipo: "entrar", ...quieta }, "Perdí mi celular", ["onIr", "celular_perdido"]],
    [{ tipo: "entrada_fallida", ...quieta }, "Intentar de nuevo", ["onEntrar"]],
    [{ tipo: "entrada_fallida", ...quieta }, "Perdí o cambié de celular", ["onIr", "celular_perdido"]],
    [{ tipo: "sesion_cerrada", ...quieta }, "Entrar con mi cara o huella", ["onEntrar"]],
    [{ tipo: "equipo_no_sirve" }, "Probar otra vez", ["onIr", "primera"]],
    [{ tipo: "sin_conexion", ...quieta }, "Intentar de nuevo", ["onReintentar"]],
    [{ tipo: "no_responde", ...quieta }, "Intentar de nuevo", ["onReintentar"]],
    [{ tipo: "ya_registrado", ...quieta }, "Entrar con mi cara o huella", ["onEntrar"]],
    [{ tipo: "registro_incierto", ...quieta }, "Entrar con mi cara o huella", ["onEntrar"]],
    [{ tipo: "sin_cliente", ...quieta }, "Salir", ["onSalir"]],
    [{ tipo: "varios_clientes", ...quieta }, "Salir", ["onSalir"]],
  ])("%o · %s", (estado, nombre, esperada) => {
    mostrar(estado);

    tocar(nombre);

    expect(llamadas()).toEqual([esperada]);
  });

  test("«celular perdido» solo explica: su único botón vuelve a entrar", () => {
    mostrar({ tipo: "celular_perdido" });

    botones().forEach((b) => act(() => b.click()));

    expect(llamadas()).toEqual([["onIr", "entrar"]]);
  });
});

describe("mientras el equipo muestra su ventana", () => {
  /** Como lo hará quien use la pantalla: enciende la espera en el mismo toque. */
  function ConEspera() {
    const [esperando, setEsperando] = useState(false);
    const onEntrar = () => {
      acciones.onEntrar();
      setEsperando(true);
    };
    return createElement(PantallaEntrada, { ...acciones, onEntrar, equipo: "celular", estado: { tipo: "entrar", esperando } });
  }

  test("dos toques seguidos dan una sola llamada", () => {
    pintar(createElement(ConEspera));

    tocar("Entrar con mi cara o huella");
    tocar("Entrar con mi cara o huella");

    expect(acciones.onEntrar).toHaveBeenCalledTimes(1);
  });

  test("el foco sigue en el botón tocado", () => {
    pintar(createElement(ConEspera));

    tocar("Entrar con mi cara o huella");

    expect(document.activeElement).toBe(boton("Entrar con mi cara o huella"));
  });

  test.each([
    "primera",
    "que_guarda",
    "registrado",
    "registro_fallido",
    "entrar",
    "entrada_fallida",
    "sesion_cerrada",
    "sin_conexion",
    "no_responde",
    "ya_registrado",
    "sin_cliente",
    "varios_clientes",
    "registro_incierto",
  ] as const)(
    "en %s los botones se anuncian apagados, siguen enfocables y ninguno llama a nada",
    (tipo) => {
      mostrar({ tipo, esperando: true } as EstadoEntrada);

      botones().forEach((b) => act(() => b.click()));

      expect(botones().length).toBeGreaterThan(0);
      expect(botones().map((b) => [b.getAttribute("aria-disabled"), b.disabled])).toEqual(botones().map(() => ["true", false]));
      expect(llamadas()).toEqual([]);
    },
  );

  test("sin esperar, ningún botón se anuncia apagado", () => {
    mostrar({ tipo: "primera", ...quieta });

    expect(botones().map((b) => b.getAttribute("aria-disabled"))).toEqual([null, null]);
  });
});

describe("dos toques antes de que el padre cambie el estado", () => {
  const CON_ESPERA = [
    ["primera", "Registrar este celular", "onRegistrar"],
    ["entrar", "Entrar con mi cara o huella", "onEntrar"],
    ["registrado", "Entrar", "onContinuar"],
    ["sin_conexion", "Intentar de nuevo", "onReintentar"],
    ["sin_cliente", "Salir", "onSalir"],
  ] as const;

  test.each(CON_ESPERA)("en %s, «%s» llama una sola vez, aun sin volver a pintar", (tipo, nombre, accion) => {
    mostrar({ tipo, ...quieta });

    act(() => {
      boton(nombre).click();
      boton(nombre).click();
    });
    tocar(nombre);

    expect(acciones[accion]).toHaveBeenCalledTimes(1);
  });

  test("volver a pintar con el mismo estado no suelta el candado", () => {
    const estado = { tipo: "entrar", ...quieta } as const;
    mostrar(estado);
    tocar("Entrar con mi cara o huella");

    mostrar(estado);
    tocar("Entrar con mi cara o huella");

    expect(acciones.onEntrar).toHaveBeenCalledTimes(1);
  });

  test("un estado nuevo lo suelta, aunque diga lo mismo (falló o se canceló)", () => {
    mostrar({ tipo: "entrar", ...quieta });
    tocar("Entrar con mi cara o huella");

    mostrar({ tipo: "entrar", ...quieta });
    tocar("Entrar con mi cara o huella");

    expect(acciones.onEntrar).toHaveBeenCalledTimes(2);
  });

  test("también lo suelta volver a un estado que ya se había visto", () => {
    const entrar = { tipo: "entrar", ...quieta } as const;
    mostrar(entrar);
    tocar("Entrar con mi cara o huella");

    mostrar({ tipo: "entrar", esperando: true });
    mostrar(entrar);
    tocar("Entrar con mi cara o huella");

    expect(acciones.onEntrar).toHaveBeenCalledTimes(2);
  });

  test("no frena los botones que solo cambian de pantalla", () => {
    mostrar({ tipo: "entrar", ...quieta });
    tocar("Entrar con mi cara o huella");

    tocar("Perdí mi celular");

    expect(acciones.onIr.mock.calls).toEqual([["celular_perdido"]]);
  });
});

describe("foco", () => {
  test.each([
    ["sin más", (nodo: ReactNode) => nodo],
    ["en StrictMode", (nodo: ReactNode) => createElement(StrictMode, null, nodo)],
  ])("en la primera carga no se mueve (%s)", (_, envolver) => {
    pintar(envolver(pantalla({ tipo: "primera", ...quieta })));

    expect(document.activeElement).toBe(document.body);
  });

  test("al cambiar de pantalla va al título, que es un elemento nuevo", () => {
    mostrar({ tipo: "primera", ...quieta });
    const anterior = titulo();

    mostrar({ tipo: "que_guarda", ...quieta });

    expect(titulo()).not.toBe(anterior);
    expect(document.activeElement).toBe(titulo());
  });

  test("al empezar una espera no se mueve", () => {
    mostrar({ tipo: "entrar", ...quieta });

    mostrar({ tipo: "entrar", esperando: true });

    expect(document.activeElement).toBe(document.body);
  });

  test("al terminar una espera en la misma pantalla va al título, para que se oiga otra vez", () => {
    mostrar({ tipo: "entrada_fallida", ...quieta });
    mostrar({ tipo: "entrada_fallida", esperando: true });

    mostrar({ tipo: "entrada_fallida", ...quieta });

    expect(document.activeElement).toBe(titulo());
  });

  test("si el reintento sin conexión vuelve a fallar, va al título aunque diga lo mismo", () => {
    mostrar({ tipo: "sin_conexion", ...quieta });
    mostrar({ tipo: "sin_conexion", esperando: true });

    mostrar({ tipo: "sin_conexion", ...quieta });

    expect(document.activeElement).toBe(titulo());
  });

  test("volver a pintar lo mismo no lo mueve", () => {
    mostrar({ tipo: "entrar", ...quieta });

    mostrar({ tipo: "entrar", ...quieta });

    expect(document.activeElement).toBe(document.body);
  });
});

describe("esfera", () => {
  const ultima = () => motor.cambiar.mock.calls.at(-1);

  test("se monta una sola vez y sigue al cambiar de pantalla y de espera", () => {
    mostrar({ tipo: "entrar", ...quieta });
    expect(ultima()).toEqual(["calma", { tono: "reposo", recogida: false }]);

    mostrar({ tipo: "entrada_fallida", ...quieta });
    expect(ultima()).toEqual(["calma", { tono: "tropiezo", recogida: false }]);

    mostrar({ tipo: "entrada_fallida", esperando: true });
    expect(ultima()).toEqual(["pensando", { tono: "tropiezo", recogida: false }]);

    mostrar({ tipo: "registrado", esperando: true });
    expect(ultima()).toEqual(["pensando", { tono: "reposo", recogida: true }]);

    mostrar({ tipo: "dentro" });
    expect(ultima()).toEqual(["calma", { tono: "reposo", recogida: true }]);
    expect(motor.montar).toHaveBeenCalledTimes(1);
  });
});

describe("texto oculto para el lector de pantalla", () => {
  const region = () => contenedor.querySelector('[role="status"]')!;

  test("la región está siempre y solo habla con la ventana del sistema abierta", () => {
    mostrar({ tipo: "entrar", ...quieta });
    const antes = region();
    expect(antes.textContent).toBe("");

    mostrar({ tipo: "entrar", esperando: true });
    expect(region().textContent).toBe("");

    mostrar({ tipo: "entrar", esperando: true, ventanaAbierta: true });
    expect(region()).toBe(antes);
    expect(region().textContent).toBe("Esperando a su equipo.");

    mostrar({ tipo: "entrar", ...quieta });
    expect(region().textContent).toBe("");
  });
});
