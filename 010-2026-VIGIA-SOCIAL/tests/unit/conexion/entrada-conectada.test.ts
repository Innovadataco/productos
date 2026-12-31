// @vitest-environment jsdom
/** F4: los puertos de verdad armados en el navegador. La red es simulada. */
import { act, createElement, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { EntradaConectada, type Navegador } from "@/conexion/entrada/EntradaConectada";
import type { Inicio, LlavesDelEquipo } from "@/pantallas/entrada/puertos";
import { crearOyentes } from "./navegador-falso";
import { apartarCodigo } from "@/conexion/entrada/codigo-del-enlace";

vi.mock("@/pantallas/esfera/motor", () => ({ montarEsfera: () => ({ cambiar: vi.fn(), fijarQuieta: vi.fn(), desmontar: vi.fn() }) }));
vi.mock("@/pantallas/esfera/entorno-navegador", () => ({ crearEntornoNavegador: () => ({}) }));

const PRIMERA_VEZ: Inicio = { pagina: "primera_vez" };
const RAIZ: Inicio = { pagina: "raiz", sesion: "ninguna" };
const registro = { challenge: "reto-inventado", rp: {}, user: { id: "u" }, pubKeyCredParams: [] };
const CUERPOS: Readonly<Record<string, object>> = {
  "/api/acceso/enlace": { estado: "sirve" },
  "/api/acceso/registro/empezar": { estado: "listo", opciones: registro },
};
const llaves = (): LlavesDelEquipo => ({ disponibles: () => true, registrar: vi.fn(), entrar: vi.fn() });

let raiz: Root;
let traer: ReturnType<typeof vi.fn<typeof fetch>>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  traer = vi.fn<typeof fetch>(async (url) => new Response(JSON.stringify(CUERPOS[String(url)] ?? {})));
  vi.stubGlobal("fetch", traer);
  raiz = createRoot(document.body.appendChild(document.createElement("div")));
});

afterEach(() => {
  act(() => raiz.unmount());
  document.body.replaceChildren();
  window.history.replaceState(null, "", "/");
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function navegadorFalso(hash = "#codigo-inventado") {
  const ventana = {
    ...crearOyentes(),
    location: { pathname: "/primera-vez", hash, replace: vi.fn(), reload: vi.fn() },
    history: { state: null, replaceState: vi.fn(() => void (ventana.location.hash = "")) },
    Date,
    setTimeout: (hacer: () => void, ms: number) => setTimeout(hacer, ms) as unknown as number,
    clearTimeout: (id: number) => clearTimeout(id),
  };
  const documento = { ...crearOyentes(), visibilityState: "visible" as const };
  const navegador = vi.fn((): Navegador => ({ ventana, documento }));
  // Lo que en la aplicación hace instrumentation-client antes de montar.
  apartarCodigo(ventana);
  return { ventana, documento, navegador };
}

type Props = Parameters<typeof EntradaConectada>[0];
const montar = async (props: Omit<Props, "equipo">, estricto = false) => {
  const nodo = createElement(EntradaConectada, { equipo: "celular", ...props });
  await act(async () => raiz.render(estricto ? createElement(StrictMode, null, nodo) : nodo));
  await act(async () => void (await vi.advanceTimersByTimeAsync(1)));
};
const rutas = () => traer.mock.calls.map(([url]) => String(url));
const titulo = () => document.querySelector("h1")!.textContent;

describe("con el navegador de verdad", () => {
  test("en StrictMode el enlace se mira una sola vez y se borra de la dirección", async () => {
    window.history.replaceState(null, "", "/primera-vez#codigo-inventado");
    apartarCodigo(window);

    await montar({ inicio: PRIMERA_VEZ }, true);

    expect(rutas().filter((r) => r === "/api/acceso/enlace")).toHaveLength(1);
    expect(traer.mock.calls[0][1]!.body).toBe('{"codigo":"codigo-inventado"}');
    expect(window.location.hash).toBe("");
  });

  test("sin PublicKeyCredential, un toque dice que el equipo no sirve y no pide opciones", async () => {
    await montar({ inicio: RAIZ });

    await act(async () => [...document.querySelectorAll("button")].find((b) => b.textContent!.startsWith("Entrar"))!.click());

    expect([titulo(), rutas()]).toEqual(["Este celular no puede guardar su llave.", []]);
  });
});

describe("las llaves de verdad", () => {
  test("con opciones listas, el toque llega a `navigator.credentials.get` en el mismo turno", async () => {
    const get = vi.fn(() => new Promise(() => undefined));
    vi.stubGlobal("PublicKeyCredential", function PublicKeyCredential() {});
    Object.defineProperty(navigator, "credentials", { configurable: true, value: { get } });
    traer.mockImplementation(async () => new Response('{"estado":"listo","opciones":{"challenge":"cmV0bw"}}'));
    await montar({ inicio: RAIZ });
    const entrar = [...document.querySelectorAll("button")].find((b) => b.textContent!.startsWith("Entrar"))!;

    act(() => {
      entrar.click();
      expect(get).toHaveBeenCalledTimes(1);
    });
  });
});

describe("montaje", () => {
  test("los puertos se arman una vez, aunque se vuelva a pintar", async () => {
    const { navegador } = navegadorFalso();
    await montar({ inicio: PRIMERA_VEZ, navegador, crearLlaves: llaves });
    const antes = navegador.mock.calls.length;

    await montar({ inicio: PRIMERA_VEZ, navegador, crearLlaves: llaves });

    expect([antes, navegador.mock.calls.length]).toEqual([1, 1]);
  });

  test.each([false, true])("al desmontar no quedan oyentes ni temporizadores (StrictMode: %s)", async (estricto) => {
    const { ventana, documento, navegador } = navegadorFalso();
    await montar({ inicio: PRIMERA_VEZ, navegador, crearLlaves: llaves }, estricto);
    // Oyentes: otro enlace, visibilidad y pageshow. Temporizador: renovar las opciones.
    expect([ventana.cuantos(), documento.cuantos(), vi.getTimerCount()]).toEqual([2, 1, 1]);

    act(() => raiz.unmount());

    expect([ventana.cuantos(), documento.cuantos(), vi.getTimerCount()]).toEqual([0, 0, 0]);
  });

  test("otro enlace en la misma pestaña recarga", async () => {
    const { ventana, navegador } = navegadorFalso();
    await montar({ inicio: PRIMERA_VEZ, navegador, crearLlaves: llaves });

    ventana.location.hash = "#otro-inventado";
    ventana.emitir("hashchange");

    expect(ventana.location.reload).toHaveBeenCalledTimes(1);
  });

  test("fuera de /primera-vez un fragmento no recarga nada", async () => {
    const { ventana, navegador } = navegadorFalso();
    await montar({ inicio: RAIZ, navegador, crearLlaves: llaves });

    ventana.location.hash = "#algo";
    ventana.emitir("hashchange");

    expect(ventana.location.reload).not.toHaveBeenCalled();
  });

  test("volver desde la caché de páginas pide opciones nuevas", async () => {
    const { ventana, navegador } = navegadorFalso();
    await montar({ inicio: PRIMERA_VEZ, navegador, crearLlaves: llaves });
    const pedidas = () => rutas().filter((r) => r.endsWith("registro/empezar")).length;
    expect(pedidas()).toBe(1);

    await act(async () => ventana.emitir("pageshow", { persisted: true }));

    expect(pedidas()).toBe(2);
  });
});
