// @vitest-environment jsdom
/** Ningún toque encadena red y ventana: mientras faltan las opciones, el botón está bloqueado. */
import { act, createElement, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { EstadoEntrada } from "@/pantallas/entrada/contrato";
import { PantallaEntrada } from "@/pantallas/entrada/PantallaEntrada";
import type { Inicio } from "@/pantallas/entrada/puertos";
import { useEntrada } from "@/pantallas/entrada/useEntrada";
import { crearPuertosDePrueba } from "./apoyo-puertos";

vi.mock("@/pantallas/esfera/motor", () => ({ montarEsfera: () => ({ cambiar: vi.fn(), fijarQuieta: vi.fn(), desmontar: vi.fn() }) }));
vi.mock("@/pantallas/esfera/entorno-navegador", () => ({ crearEntornoNavegador: () => ({}) }));

const MINUTO = 60_000;
const PRIMERA_VEZ: Inicio = { pagina: "primera_vez" };
const RAIZ: Inicio = { pagina: "raiz", sesion: "ninguna" };
const listo = { ok: true, estado: "listo", opciones: { reto: "inventado" } };
const nuevas = { ok: true, estado: "listo", opciones: { reto: "otro inventado" } };
const si = (estado: string) => ({ ok: true, estado });
const falla = (tipo: string) => ({ ok: false, falla: tipo });
const hecho = { ok: true, respuesta: { id: "inventado" } };
const cancelado = { ok: false, error: "NotAllowedError" };

let contenedor: HTMLDivElement;
let raiz: Root;
let p: ReturnType<typeof crearPuertosDePrueba>;
let entrada: ReturnType<typeof useEntrada>;
let vistos: EstadoEntrada[];

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  contenedor = document.body.appendChild(document.createElement("div"));
  raiz = createRoot(contenedor);
  p = crearPuertosDePrueba();
  vistos = [];
});

afterEach(() => {
  act(() => raiz.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function Anfitrion({ inicio }: { readonly inicio: Inicio }) {
  entrada = useEntrada({ puertos: p.puertos, inicio, equipo: "celular" });
  if (vistos.at(-1) !== entrada.estado) vistos.push(entrada.estado);
  return createElement(PantallaEntrada, { estado: entrada.estado, equipo: "celular", ...entrada.acciones });
}

const abrir = async (inicio: Inicio, estricto = false) => {
  const nodo = createElement(Anfitrion, { inicio });
  await act(async () => raiz.render(estricto ? createElement(StrictMode, null, nodo) : nodo));
};
const boton = (nombre: string) => [...contenedor.querySelectorAll("button")].find((b) => b.textContent === nombre)!;
const tocar = (nombre: string) => act(async () => boton(nombre).click());
const ultimo = (nombre: string) => p.pedidos.findLast((uno) => uno.nombre === nombre)!;
/** Contesta el último pedido de ese nombre. */
const contestar = (nombre: string, valor: unknown) => act(async () => ultimo(nombre).resolver(valor));
const lanzar = (nombre: string, error: unknown) => act(async () => ultimo(nombre).rechazar(error));
const pasar = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const verPagina = (visible: boolean) => act(async () => p.verPagina(visible));
const cuantos = (nombre: string) => p.nombres().filter((n) => n === nombre).length;
const estado = () => entrada.estado;
const anuncio = () => contenedor.querySelector('[role="status"]')!.textContent;

/** /primera-vez con el enlace bueno y las opciones ya recibidas. */
async function enPrimera() {
  await abrir(PRIMERA_VEZ);
  await contestar("mirarEnlace", si("sirve"));
  await contestar("empezarRegistro", listo);
}
async function enEntrar() {
  await abrir(RAIZ);
  await contestar("empezarEntrada", listo);
}

const REGISTRAR = "Registrar este celular";
const ENTRAR = "Entrar con mi cara o huella";
const REINTENTAR = "Intentar de nuevo";

/** Entra, el equipo responde y el servidor contesta `fallo`: queda pidiendo opciones nuevas. */
async function trasFallarLaEntrada() {
  await enEntrar();
  await tocar(ENTRAR);
  await contestar("entrar", hecho);
  await contestar("terminarEntrada", si("fallo"));
}

const LENTA = "Un momento, estoy preparando la entrada.";
const FALLO = "No pude prepararme. Toque el botón para intentar de nuevo.";
const LISTA = "Ya está listo. Toque el botón.";
const bloqueado = (nombre: string) => boton(nombre).getAttribute("aria-disabled") === "true";
const tituloConFoco = () => document.activeElement === contenedor.querySelector("h1");

type Camino = [string, () => Promise<unknown>, string, "empezarEntrada" | "empezarRegistro", "entrar" | "registrar"];
const PREPARANDO: Camino[] = [
  ["al cargar", () => abrir(RAIZ), ENTRAR, "empezarEntrada", "entrar"],
  ["al volver a la pestaña", async () => (await enEntrar(), await verPagina(false), await verPagina(true)), ENTRAR, "empezarEntrada", "entrar"],
  ["al renovar", async () => (await enEntrar(), await pasar(4 * MINUTO)), ENTRAR, "empezarEntrada", "entrar"],
  ["tras cancelar", async () => (await enEntrar(), await tocar(ENTRAR), await contestar("entrar", cancelado)), REINTENTAR, "empezarEntrada", "entrar"],
  ["tras fallar", () => trasFallarLaEntrada(), REINTENTAR, "empezarEntrada", "entrar"],
  ["al cargar el registro", async () => (await abrir(PRIMERA_VEZ), await contestar("mirarEnlace", si("sirve"))), REGISTRAR, "empezarRegistro", "registrar"],
];

describe.each(PREPARANDO)("%s", (_, preparar, nombre, pedido, ventana) => {
  test("un toque no pide ni abre nada; al llegar, abre en el acto y sin pedir", async () => {
    await preparar();
    const antes = p.pedidos.length;

    expect([bloqueado(nombre), estado()]).toEqual([true, expect.objectContaining({ esperando: false })]);
    await tocar(nombre);
    expect(p.pedidos.length).toBe(antes);

    await contestar(pedido, nuevas);
    expect(bloqueado(nombre)).toBe(false);
    act(() => {
      boton(nombre).click();
      expect(p.nombres().slice(antes)).toEqual([ventana]);
    });
  });
});

describe("el botón bloqueado, por sí solo", () => {
  test.each([
    ["ventana", ["ir"]],
    ["todo", []],
  ] as const)("preparando %s: al oprimir solo responde %j", async (preparando, responde) => {
    const acciones = { onRegistrar: vi.fn(), onEntrar: vi.fn(), onContinuar: vi.fn(), onReintentar: vi.fn(), onSalir: vi.fn(), onIr: vi.fn() };
    const estado = { tipo: "entrar", esperando: false, preparando } as const;
    await act(async () => raiz.render(createElement(PantallaEntrada, { estado, equipo: "celular", ...acciones })));

    await tocar(ENTRAR);
    await tocar("Perdí mi celular");

    // El de la ventana avisa siempre: el controlador responde «Un momento» sin pedir ni abrir.
    expect([acciones.onEntrar.mock.calls.length, acciones.onIr.mock.calls.length]).toEqual([1, responde.length]);
  });
});

describe("lo que se ve", () => {
  test("lo demás sigue libre y nada se dice antes de 600 ms", async () => {
    await abrir(RAIZ);

    await pasar(599);
    expect([anuncio(), bloqueado("Perdí mi celular"), boton(ENTRAR).hasAttribute("data-breve")]).toEqual(["", false, true]);
    await pasar(1);

    expect([anuncio(), boton(ENTRAR).hasAttribute("data-breve")]).toEqual([LENTA, false]);
    expect(estado()).toMatchObject({ preparando: "ventana", preparacion: "lenta", esperando: false });
  });

  test("si llega antes, nada aparece ni queda reloj de aviso", async () => {
    await abrir(RAIZ);
    await pasar(300);

    await contestar("empezarEntrada", listo);
    await pasar(1000);

    expect([anuncio(), estado()]).toEqual(["", { tipo: "entrar", esperando: false }]);
  });

  test("una renovación no mueve el foco", async () => {
    await enEntrar();
    boton("Perdí mi celular").focus();

    await pasar(4 * MINUTO + 700);
    await contestar("empezarEntrada", nuevas);

    expect(document.activeElement).toBe(boton("Perdí mi celular"));
  });

  test("en la primera carga de /primera-vez el foco no salta al título", async () => {
    await enPrimera();

    expect([estado().tipo, tituloConFoco()]).toEqual(["primera", false]);
  });
});

describe.each([
  ["entrar", () => abrir(RAIZ), ENTRAR, "empezarEntrada", "entrar"],
  ["registrar", async () => (await abrir(PRIMERA_VEZ), await contestar("mirarEnlace", si("sirve"))), REGISTRAR, "empezarRegistro", "primera"],
] as const)("si falla sin toque, al %s", (_, preparar, nombre, pedido, pantalla) => {
  const fallar = async () => (await preparar(), await contestar(pedido, falla("sin_respuesta")));

  test("se activa y lo dice; el toque solo pide, y al llegar queda listo", async () => {
    await fallar();
    expect([anuncio(), bloqueado(nombre)]).toEqual([FALLO, false]);

    await tocar(nombre);
    expect([cuantos(pedido), bloqueado(nombre)]).toEqual([2, true]);
    await contestar(pedido, listo);

    expect([anuncio(), bloqueado(nombre), cuantos("entrar") + cuantos("registrar")]).toEqual([LISTA, false, 0]);
  });

  test("si vuelve a fallar, va a su pantalla; «Intentar de nuevo» solo pide y regresa", async () => {
    await fallar();
    await tocar(nombre);
    await contestar(pedido, falla("ocupado"));
    expect(estado()).toEqual({ tipo: "no_responde", esperando: false });
    await pasar(MINUTO);
    expect(cuantos(pedido)).toBe(2);

    await tocar(REINTENTAR);
    await contestar(pedido, falla("sin_respuesta"));
    expect(estado()).toEqual({ tipo: "sin_conexion", esperando: false });

    await tocar(REINTENTAR);
    await contestar(pedido, listo);
    expect(estado()).toEqual({ tipo: pantalla, esperando: false, preparacion: "lista" });
    expect([anuncio(), cuantos("entrar") + cuantos("registrar")]).toEqual([LISTA, 0]);
  });
});

describe("ningún camino queda preparando", () => {
  test("oculta y vencida: el botón está activo y el toque solo pide", async () => {
    await enEntrar();
    await verPagina(false);
    await pasar(5 * MINUTO);
    await verPagina(true);
    await contestar("empezarEntrada", falla("no_disponible"));

    expect([bloqueado(ENTRAR), anuncio()]).toEqual([false, FALLO]);
  });

  test("429 hasta agotar las esperas: termina activo y lo dice", async () => {
    await abrir(RAIZ);
    for (const espera of [2000, 4000, 8000]) {
      await contestar("empezarEntrada", falla("ocupado"));
      expect(bloqueado(ENTRAR)).toBe(true);
      await pasar(espera);
    }
    await contestar("empezarEntrada", falla("ocupado"));

    expect([bloqueado(ENTRAR), anuncio()]).toEqual([false, FALLO]);
  });
});

describe("el enlace y la raíz", () => {
  test.each(["mirarEnlace", "empezarRegistro"])("un 400 en %s pide abrir otra vez el enlace", async (paso) => {
    await abrir(PRIMERA_VEZ);
    if (paso === "empezarRegistro") await contestar("mirarEnlace", si("sirve"));

    await contestar(paso, falla("invalido"));

    expect(estado()).toEqual({ tipo: "enlace_sin_codigo" });
  });

  test("sin código, se puede ir a entrar", async () => {
    p = crearPuertosDePrueba(null);
    await abrir(PRIMERA_VEZ);

    await tocar("Ya tengo este celular registrado");

    expect(estado()).toMatchObject({ tipo: "entrar" });
  });

  test("con «no sirve» el adelanto se detiene", async () => {
    await abrir(PRIMERA_VEZ);
    await contestar("mirarEnlace", si("sirve"));
    await contestar("empezarRegistro", si("no_sirve"));

    await verPagina(true);
    await pasar(10 * MINUTO);

    expect(cuantos("empezarRegistro")).toBe(1);
  });

  test("en la raíz, «Probar otra vez» lleva a entrar", async () => {
    p.puertos.llaves.disponibles.mockReturnValue(false);
    await abrir(RAIZ);
    await tocar(ENTRAR);

    await tocar("Probar otra vez");

    expect(estado().tipo).toBe("entrar");
  });

  test("si el navegador no llega a irse, «inicio» no queda esperando", async () => {
    await abrir({ pagina: "raiz", sesion: "no_disponible" });

    await tocar(REINTENTAR);

    expect(estado()).toEqual({ tipo: "no_responde", esperando: false });
  });
});

describe("después de un registro incierto", () => {
  async function incierto() {
    await enPrimera();
    await tocar(REGISTRAR);
    await contestar("registrar", hecho);
    await contestar("terminarRegistro", falla("sin_respuesta"));
  }
  const sigueIncierto = () => {
    expect(estado()).toMatchObject({ tipo: "registro_incierto", esperando: false });
    expect(contenedor.textContent).not.toContain("Nada se perdió");
  };

  test.each([falla("sin_respuesta"), falla("no_disponible"), falla("ocupado")])("al pedir opciones: %j", async (respuesta) => {
    await incierto();
    await contestar("empezarEntrada", respuesta);
    if (respuesta.falla === "ocupado") await pasar(20_000);
    else await tocar(ENTRAR);
    if (respuesta.falla !== "ocupado") await contestar("empezarEntrada", respuesta);

    sigueIncierto();
  });

  test.each(["terminarEntrada", "elegirCliente"])("con falla en %s", async (paso) => {
    await incierto();
    await contestar("empezarEntrada", listo);
    await tocar(ENTRAR);
    await contestar("entrar", hecho);
    if (paso === "elegirCliente") await contestar("terminarEntrada", si("entro"));
    await contestar(paso, falla("sin_respuesta"));

    // Entrado, ya se sabe: ahí sí puede decirse.
    if (paso === "elegirCliente") expect(estado().tipo).toBe("sin_conexion");
    else sigueIncierto();
  });
});

describe("nadie se queda sin respuesta", () => {
  test("si ya se dijo «Un momento», al llegar se dice que está listo", async () => {
    await abrir(RAIZ);
    await pasar(600);

    await contestar("empezarEntrada", listo);

    expect([anuncio(), bloqueado(ENTRAR)]).toEqual([LISTA, false]);
  });

  test.each([
    ["al cargar", () => abrir(RAIZ), ENTRAR],
    ["tras fallar", () => trasFallarLaEntrada(), REINTENTAR],
  ] as const)("%s, un toque antes de los 600 ms lo dice ya, sin pedir ni abrir", async (_, preparar, nombre) => {
    await preparar();
    const antes = p.pedidos.length;

    await tocar(nombre);
    expect([anuncio(), p.pedidos.length, bloqueado(nombre)]).toEqual([LENTA, antes, true]);
    await contestar("empezarEntrada", nuevas);

    expect([anuncio(), p.pedidos.length]).toEqual([LISTA, antes]);
  });

  test("un toque mientras se espera el reintento de un 429 no cambia de pantalla", async () => {
    await abrir(RAIZ);
    await contestar("empezarEntrada", falla("ocupado"));

    await tocar(ENTRAR);

    expect([estado().tipo, anuncio(), cuantos("empezarEntrada")]).toEqual(["entrar", LENTA, 1]);
  });

  test.each([falla("sin_respuesta"), falla("ocupado")])("registro incierto y otra falla (%j): se vuelve a decir", async (respuesta) => {
    await enPrimera();
    await tocar(REGISTRAR);
    await contestar("registrar", hecho);
    await contestar("terminarRegistro", falla("sin_respuesta"));
    await contestar("empezarEntrada", falla("sin_respuesta"));
    expect(anuncio()).toBe(FALLO);

    await tocar(ENTRAR);
    // Mientras pide, el aviso cambia: así vuelve a anunciarse aunque después diga lo mismo.
    expect(anuncio()).toBe(LENTA);
    await contestar("empezarEntrada", respuesta);

    expect([estado().tipo, anuncio(), bloqueado(ENTRAR)]).toEqual(["registro_incierto", FALLO, false]);
  });
});
