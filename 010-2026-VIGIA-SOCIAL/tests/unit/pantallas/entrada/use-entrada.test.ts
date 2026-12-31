// @vitest-environment jsdom
/** F3: el recorrido con puertos de prueba. Cada respuesta llega cuando la prueba lo decide; el reloj es falso. */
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

describe("primera vez", () => {
  test("mira el enlace, y solo después pide las opciones", async () => {
    await abrir(PRIMERA_VEZ);
    expect([p.nombres(), estado()]).toEqual([["mirarEnlace"], { tipo: "primera", esperando: true }]);
    expect(p.pedidos[0].args).toEqual(["codigo-inventado"]);

    await contestar("mirarEnlace", si("sirve"));

    expect(p.nombres()).toEqual(["mirarEnlace", "empezarRegistro"]);
    expect(estado()).toEqual({ tipo: "primera", esperando: false });
  });

  test("sin código no dice que el enlace no sirve ni pide nada", async () => {
    p = crearPuertosDePrueba(null);

    await abrir(PRIMERA_VEZ);

    expect(estado()).toEqual({ tipo: "enlace_sin_codigo" });
    expect(contenedor.textContent).not.toMatch(/no sirve/i);
    expect(p.pedidos).toEqual([]);
  });

  test("en StrictMode el código sobrevive y el enlace se mira una sola vez", async () => {
    await abrir(PRIMERA_VEZ, true);

    expect(p.nombres()).toEqual(["mirarEnlace"]);
    expect(p.pedidos[0].args).toEqual(["codigo-inventado"]);
  });

  test("registrar, y «Entrar» va directo a elegir cliente", async () => {
    await enPrimera();
    await tocar(REGISTRAR);
    await contestar("registrar", hecho);
    expect(p.pedidos.at(-1)).toMatchObject({ nombre: "terminarRegistro", args: [hecho.respuesta, "celular"] });
    await contestar("terminarRegistro", si("registrado"));
    const antes = p.pedidos.length;

    await tocar("Entrar");
    expect(estado()).toEqual({ tipo: "registrado", esperando: true });
    expect(p.nombres().slice(antes)).toEqual(["elegirCliente"]);

    await contestar("elegirCliente", si("elegido"));
    expect(p.puertos.navegacion.irAInicio).toHaveBeenCalledTimes(1);
  });
});

describe("el toque abre la ventana", () => {
  test.each([
    ["registrar", enPrimera, REGISTRAR],
    ["entrar", enEntrar, ENTRAR],
  ] as const)("con opciones listas, al %s: 0 pedidos antes y en el mismo evento", async (ventana, preparar, nombre) => {
    await preparar();
    const antes = p.pedidos.length;

    act(() => {
      boton(nombre).click();
      // Aquí no ha corrido ninguna promesa: la ventana ya tiene que estar pedida.
      expect(p.nombres().slice(antes)).toEqual([ventana]);
    });

    expect(p.pedidos.at(-1)!.args).toEqual([listo.opciones]);
    expect(estado()).toMatchObject({ esperando: true, ventanaAbierta: true });
    expect(anuncio()).toBe("Esperando a su equipo.");
  });

  test("más de 5 minutos abierta y luego el toque: opciones vigentes, sin pedido previo", async () => {
    await enEntrar();
    await pasar(4 * MINUTO);
    await contestar("empezarEntrada", nuevas);
    await pasar(2 * MINUTO);
    const antes = p.pedidos.length;

    act(() => {
      boton(ENTRAR).click();
      expect(p.nombres().slice(antes)).toEqual(["entrar"]);
    });

    expect(p.pedidos.at(-1)!.args).toEqual([nuevas.opciones]);
  });

  test("toque antes de que lleguen: espera ese único pedido y abre al llegar", async () => {
    await abrir(RAIZ);

    await tocar(ENTRAR);
    expect(estado()).toEqual({ tipo: "entrar", esperando: true });
    expect([p.nombres(), anuncio()]).toEqual([["empezarEntrada"], ""]);

    await contestar("empezarEntrada", listo);
    expect(p.nombres()).toEqual(["empezarEntrada", "entrar"]);
    expect(estado()).toMatchObject({ ventanaAbierta: true });
  });

  test("toque antes de que lleguen y el pedido falla: el estado de la tabla, sin pedir otra vez", async () => {
    await abrir(RAIZ);
    await tocar(ENTRAR);

    await contestar("empezarEntrada", falla("sin_respuesta"));

    expect(estado()).toEqual({ tipo: "sin_conexion", esperando: false });
    expect(cuantos("empezarEntrada")).toBe(1);
  });

  test("dos toques seguidos abren una sola ventana", async () => {
    await enEntrar();

    act(() => {
      entrada.acciones.onEntrar();
      entrada.acciones.onEntrar();
    });

    expect([cuantos("entrar"), cuantos("empezarEntrada")]).toEqual([1, 1]);
  });

  test("sin llaves de acceso no se pide nada y el toque lo dice", async () => {
    p.puertos.llaves.disponibles.mockReturnValue(false);
    await abrir(RAIZ);
    expect(p.pedidos).toEqual([]);

    await tocar(ENTRAR);

    expect(estado()).toEqual({ tipo: "equipo_no_sirve" });
    expect(p.pedidos).toEqual([]);
  });
});

describe("el adelanto", () => {
  test.each([
    ["sin red", falla("sin_respuesta")],
    ["ocupado", falla("ocupado")],
  ])("si falla sin que nadie toque (%s), la pantalla no cambia y el toque vuelve a pedir", async (_, respuesta) => {
    await abrir(RAIZ);
    const antes = estado();

    await contestar("empezarEntrada", respuesta);
    expect(estado()).toBe(antes);
    expect(cuantos("empezarEntrada")).toBe(1);

    await tocar(ENTRAR);
    expect([cuantos("empezarEntrada"), cuantos("entrar")]).toEqual([2, 0]);
  });

  test("si lanza, tampoco cambia la pantalla", async () => {
    await abrir(RAIZ);

    await lanzar("empezarEntrada", new TypeError("inventado"));

    expect(estado()).toEqual({ tipo: "entrar", esperando: false });
  });

  test("«no sirve» al pedir las de registro lleva a «este enlace ya no sirve»", async () => {
    await abrir(PRIMERA_VEZ);
    await contestar("mirarEnlace", si("sirve"));

    await contestar("empezarRegistro", si("no_sirve"));

    expect(estado()).toEqual({ tipo: "enlace_no_sirve" });
  });

  test("429: espera 2, 4 y 8 segundos, y para, sin cambiar la pantalla", async () => {
    await abrir(RAIZ);
    const antes = estado();
    const pedidos = () => cuantos("empezarEntrada");

    for (const [espera, van] of [[2000, 2], [4000, 3], [8000, 4]]) {
      await contestar("empezarEntrada", falla("ocupado"));
      await pasar(espera - 1);
      expect(pedidos()).toBe(van - 1);
      await pasar(1);
      expect(pedidos()).toBe(van);
    }
    await contestar("empezarEntrada", falla("ocupado"));
    await pasar(60 * MINUTO);

    expect([pedidos(), vi.getTimerCount()]).toEqual([4, 0]);
    expect(estado()).toBe(antes);
  });

  test("el 429 no se reintenta al terminar", async () => {
    await enEntrar();
    await tocar(ENTRAR);
    await contestar("entrar", hecho);

    await contestar("terminarEntrada", falla("ocupado"));
    await pasar(MINUTO);

    expect(cuantos("terminarEntrada")).toBe(1);
  });

  test("se renuevan a los 4 minutos con la página visible", async () => {
    await enEntrar();

    await pasar(4 * MINUTO - 1);
    expect(cuantos("empezarEntrada")).toBe(1);
    await pasar(1);

    expect(cuantos("empezarEntrada")).toBe(2);
  });

  test("oculta no se renuevan; al volver a verse, sí", async () => {
    await enEntrar();
    await verPagina(false);

    await pasar(10 * MINUTO);
    expect(cuantos("empezarEntrada")).toBe(1);
    await verPagina(true);

    expect(cuantos("empezarEntrada")).toBe(2);
  });

  test("al volver a verse se piden siempre: otra pestaña pudo cambiar el reto", async () => {
    await enEntrar();
    await verPagina(false);
    await pasar(1000);

    await verPagina(true);
    expect(cuantos("empezarEntrada")).toBe(2);
    await tocar(ENTRAR);

    expect([cuantos("entrar"), cuantos("empezarEntrada")]).toEqual([0, 2]);
  });

  test("volver a la pestaña con un pedido en curso no pide otro", async () => {
    await abrir(RAIZ);

    await verPagina(false);
    await verPagina(true);

    expect(cuantos("empezarEntrada")).toBe(1);
  });

  test("volver a la pestaña con la ventana abierta o mientras se termina no pide nada", async () => {
    await enEntrar();
    await tocar(ENTRAR);
    const conVentana = p.pedidos.length;

    await verPagina(false);
    await verPagina(true);
    await pasar(10 * MINUTO);
    expect(p.pedidos.length).toBe(conVentana);

    await contestar("entrar", hecho);
    await verPagina(true);
    await pasar(10 * MINUTO);

    expect(cuantos("empezarEntrada")).toBe(1);
  });

  test("toque con las opciones vencidas: espera unas nuevas", async () => {
    await enEntrar();
    await verPagina(false);
    await pasar(5 * MINUTO);

    await tocar(ENTRAR);
    expect([cuantos("entrar"), cuantos("empezarEntrada")]).toEqual([0, 2]);
    expect(estado()).toMatchObject({ esperando: true });

    await contestar("empezarEntrada", nuevas);
    expect(ultimo("entrar").args).toEqual([nuevas.opciones]);
  });

  test("cada juego se usa una vez: cancelar dos veces pide y abre de nuevo", async () => {
    await enEntrar();
    await tocar(ENTRAR);
    await contestar("entrar", cancelado);
    const primero = estado();
    expect([primero, cuantos("empezarEntrada")]).toEqual([{ tipo: "entrada_fallida", esperando: false }, 2]);
    await contestar("empezarEntrada", listo);

    await tocar(REINTENTAR);
    await contestar("entrar", cancelado);

    expect(estado()).toEqual(primero);
    expect(estado()).not.toBe(primero);
    expect([cuantos("entrar"), cuantos("empezarEntrada")]).toEqual([2, 3]);
  });

  test("con las opciones ya listas, ir a otra pantalla y volver no pide más", async () => {
    await enPrimera();

    await tocar("¿Qué guarda Vigía?");
    await tocar("Volver");

    expect(cuantos("empezarRegistro")).toBe(1);
  });

  test("las de registro no sirven para entrar", async () => {
    await enPrimera();
    await tocar(REGISTRAR);
    await contestar("registrar", { ok: false, error: "InvalidStateError" });

    expect(estado()).toEqual({ tipo: "ya_registrado", esperando: false });
    await tocar(ENTRAR);

    expect([cuantos("empezarEntrada"), cuantos("entrar")]).toEqual([1, 0]);
  });

  test.each([
    ["con la renovación programada", enEntrar],
    ["con un pedido en curso", () => abrir(RAIZ)],
  ])("al salir a una pantalla sin ventana (%s) no queda reloj ni pedido", async (_, preparar) => {
    await preparar();
    const enCurso = ultimo("empezarEntrada").senal;
    const antes = enCurso.aborted;

    await tocar("Perdí mi celular");
    // jsdom deja un reloj de 0 ms al mover el foco: se le deja correr.
    await pasar(1);
    await verPagina(true);

    expect([antes, vi.getTimerCount(), cuantos("empezarEntrada")]).toEqual([false, 0, 1]);
  });

  test("y el pedido en curso queda cancelado", async () => {
    await abrir(RAIZ);

    await tocar("Perdí mi celular");

    expect(ultimo("empezarEntrada").senal.aborted).toBe(true);
  });
});

describe("tras un fallo, que borra el reto", () => {
  test("el botón queda en espera sin anunciar al equipo, y un toque no abre nada", async () => {
    await trasFallarLaEntrada();

    expect(estado()).toEqual({ tipo: "entrada_fallida", esperando: true });
    expect([anuncio(), cuantos("empezarEntrada")]).toEqual(["", 2]);
    act(() => {
      boton(REINTENTAR).click();
      entrada.acciones.onEntrar();
    });
    expect([cuantos("entrar"), cuantos("empezarEntrada")]).toEqual([1, 2]);
  });

  test("con las opciones nuevas, el toque abre en el acto", async () => {
    await trasFallarLaEntrada();
    await contestar("empezarEntrada", nuevas);
    expect(estado()).toEqual({ tipo: "entrada_fallida", esperando: false });

    await tocar(REINTENTAR);

    expect([cuantos("entrar"), ultimo("entrar").args]).toEqual([2, [nuevas.opciones]]);
  });

  test.each([falla("sin_respuesta"), falla("ocupado")])("si el pedido falla (%j), el botón vuelve a servir", async (respuesta) => {
    await trasFallarLaEntrada();

    await contestar("empezarEntrada", respuesta);
    expect(estado()).toEqual({ tipo: "entrada_fallida", esperando: false });
    await tocar(REINTENTAR);

    expect([cuantos("empezarEntrada"), cuantos("entrar")]).toEqual([3, 1]);
  });

  test("al registrar: igual, y «no sirve» lleva al enlace que no sirve", async () => {
    await enPrimera();
    await tocar(REGISTRAR);
    await contestar("registrar", hecho);
    await contestar("terminarRegistro", si("fallo"));
    expect(estado()).toEqual({ tipo: "registro_fallido", esperando: true });

    await contestar("empezarRegistro", si("no_sirve"));

    expect(estado()).toEqual({ tipo: "enlace_no_sirve" });
  });
});

describe("reintentar", () => {
  test("repite el paso que falló", async () => {
    await abrir(PRIMERA_VEZ);
    await contestar("mirarEnlace", falla("sin_respuesta"));

    await tocar(REINTENTAR);

    expect(cuantos("mirarEnlace")).toBe(2);
    expect(estado()).toEqual({ tipo: "sin_conexion", esperando: true });
  });

  test("si falló terminar la entrada, vuelve a empezarla y abre en el toque", async () => {
    await enEntrar();
    await tocar(ENTRAR);
    await contestar("entrar", hecho);
    await contestar("terminarEntrada", falla("sin_respuesta"));
    await contestar("empezarEntrada", nuevas);

    act(() => {
      boton(REINTENTAR).click();
      expect(cuantos("entrar")).toBe(2);
    });

    expect([cuantos("terminarEntrada"), cuantos("empezarEntrada")]).toEqual([1, 2]);
  });

  test("salir se repite si falla, y al salir queda «entrar»", async () => {
    await abrir({ pagina: "raiz", sesion: "abierta_sin_cliente" });
    await contestar("elegirCliente", si("sin_cliente"));
    await tocar("Salir");
    await contestar("salir", falla("no_disponible"));

    await tocar(REINTENTAR);
    await contestar("salir", si("fuera"));

    expect([cuantos("salir"), estado()]).toEqual([2, { tipo: "entrar", esperando: false }]);
  });

  test("con el servidor caído al abrir, recarga el inicio", async () => {
    await abrir({ pagina: "raiz", sesion: "no_disponible" });

    await tocar(REINTENTAR);

    expect(p.puertos.navegacion.irAInicio).toHaveBeenCalledTimes(1);
  });
});

describe("registro incierto", () => {
  test.each([
    ["503", falla("no_disponible")],
    ["sin respuesta", falla("sin_respuesta")],
  ])("con %s nunca reenvía el registro", async (_, respuesta) => {
    await enPrimera();
    await tocar(REGISTRAR);
    await contestar("registrar", hecho);

    await contestar("terminarRegistro", respuesta);
    expect(estado()).toEqual({ tipo: "registro_incierto", esperando: false });
    // Con las opciones de entrada ya contestadas, nada taparía un reenvío.
    await contestar("empezarEntrada", listo);
    await act(async () => entrada.acciones.onReintentar());

    expect([cuantos("terminarRegistro"), cuantos("empezarRegistro"), cuantos("registrar")]).toEqual([1, 1, 1]);
    expect(cuantos("empezarEntrada")).toBe(1);
  });

  test("si el pedido lanza, también queda incierto", async () => {
    await enPrimera();
    await tocar(REGISTRAR);
    await contestar("registrar", hecho);

    await lanzar("terminarRegistro", new Error("inventado"));

    expect(estado()).toEqual({ tipo: "registro_incierto", esperando: false });
  });
});

describe("si algo lanza", () => {
  test("cada paso termina en un estado nuevo y el botón vuelve a responder", async () => {
    await enEntrar();
    await tocar(ENTRAR);

    await lanzar("entrar", new Error("inventado"));

    expect(estado()).toEqual({ tipo: "entrada_fallida", esperando: false });
    await tocar(REINTENTAR);
    expect(estado()).toMatchObject({ esperando: true });
  });

  test("si falla cargar el inicio, se puede reintentar", async () => {
    p.puertos.navegacion.irAInicio.mockImplementationOnce(() => {
      throw new Error("inventado");
    });
    await abrir({ pagina: "raiz", sesion: "abierta_sin_cliente" });
    await contestar("elegirCliente", si("elegido"));
    expect(estado()).toEqual({ tipo: "no_responde", esperando: false });

    await tocar(REINTENTAR);

    expect(p.puertos.navegacion.irAInicio).toHaveBeenCalledTimes(2);
    expect(cuantos("elegirCliente")).toBe(1);
  });
});

describe("al desmontar", () => {
  test("cancela el pedido e ignora lo que llegue tarde", async () => {
    await abrir(PRIMERA_VEZ);
    const antes = vistos.length;

    act(() => raiz.unmount());
    await contestar("mirarEnlace", si("sirve"));

    expect(p.pedidos[0].senal.aborted).toBe(true);
    expect(p.nombres()).toEqual(["mirarEnlace"]);
    expect(vistos).toHaveLength(antes);
  });

  test("con la ventana abierta, no sigue a terminar", async () => {
    await enEntrar();
    await tocar(ENTRAR);

    act(() => raiz.unmount());
    await contestar("entrar", hecho);

    expect([ultimo("entrar").senal.aborted, cuantos("terminarEntrada")]).toEqual([true, 0]);
  });

  test.each([
    ["con la renovación programada", async () => enEntrar()],
    ["con un reintento de 429 pendiente", async () => (await abrir(RAIZ), await contestar("empezarEntrada", falla("ocupado")))],
    ["con un pedido de opciones en curso", async () => abrir(RAIZ)],
  ])("%s: ni reloj, ni pedido, ni oyente", async (_, preparar) => {
    await preparar();

    act(() => raiz.unmount());

    expect([vi.getTimerCount(), p.oyentes.size]).toEqual([0, 0]);
  });

  test("el pedido de opciones en curso queda cancelado", async () => {
    await abrir(RAIZ);

    act(() => raiz.unmount());

    expect(ultimo("empezarEntrada").senal.aborted).toBe(true);
  });
});
