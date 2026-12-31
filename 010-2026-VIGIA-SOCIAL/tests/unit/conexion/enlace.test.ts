/** F4: el código se lee del fragmento y se borra antes de que salga cualquier pedido. */
import { describe, expect, test, vi } from "vitest";
import { crearNavegacion, recargarSiLlegaOtroEnlace, type Ventana } from "@/conexion/entrada/enlace";
import { apartarCodigo, consumirCodigo } from "@/conexion/entrada/codigo-del-enlace";
import { crearServicioHttp } from "@/conexion/entrada/servicio-http";
import { Controlador } from "@/pantallas/entrada/controlador";

function ventanaFalsa(hash: string) {
  const oyentes = new Set<() => void>();
  const location = { pathname: "/primera-vez", hash, replace: vi.fn(), reload: vi.fn() };
  const estado = { de: "next" };
  const ventana: Ventana = {
    location,
    history: {
      state: estado,
      replaceState: vi.fn((_estado: unknown, _titulo: string, url: string) => {
        location.hash = url.includes("#") ? url.slice(url.indexOf("#")) : "";
      }),
    },
    addEventListener: (_tipo, avisar) => void oyentes.add(avisar),
    removeEventListener: (_tipo, avisar) => void oyentes.delete(avisar),
  };
  const llegar = (nuevo: string) => {
    location.hash = nuevo;
    oyentes.forEach((avisar) => avisar());
  };
  return { ventana, location, estado, oyentes, llegar };
}

describe("el código del enlace", () => {
  test("se entrega una vez y se borra de la dirección, sin tocar lo que guarda el historial", () => {
    const { ventana, location, estado } = ventanaFalsa("#abc-inventado");
    const navegacion = crearNavegacion(ventana);

    expect(navegacion.tomarCodigo()).toBe("abc-inventado");

    expect(ventana.history.replaceState).toHaveBeenCalledWith(estado, "", "/primera-vez");
    expect(location.hash).toBe("");
    expect(navegacion.tomarCodigo()).toBeNull();
  });

  test.each(["", "#"])("sin código (%j) no toca la dirección", (hash) => {
    const { ventana } = ventanaFalsa(hash);

    expect(crearNavegacion(ventana).tomarCodigo()).toBeNull();
    expect(ventana.history.replaceState).not.toHaveBeenCalled();
  });

  test("al inicio se va con una ruta relativa y sin dejar esta en el historial", () => {
    const { ventana, location } = ventanaFalsa("");

    crearNavegacion(ventana).irAInicio();

    expect(location.replace).toHaveBeenCalledWith("/");
  });

  test("ya está borrado cuando sale el primer pedido", async () => {
    const { ventana, location } = ventanaFalsa("#abc-inventado");
    const alPedir: unknown[] = [];
    const pedir = vi.fn<typeof fetch>(async (_, opciones) => {
      alPedir.push([location.hash, opciones!.body]);
      return new Response('{"estado":"no_sirve"}');
    });
    const controlador = new Controlador(
      {
        puertos: {
          servicio: crearServicioHttp({ traer: pedir }),
          navegacion: crearNavegacion(ventana),
          llaves: { disponibles: () => true, registrar: vi.fn(), entrar: vi.fn() },
          reloj: { ahora: () => 0, programar: () => () => undefined },
          visibilidad: { visible: () => true, alCambiar: () => () => undefined },
        },
        inicio: { pagina: "primera_vez" },
        equipo: "celular",
      },
      () => undefined,
    );

    const detener = controlador.arrancar();
    await vi.waitFor(() => expect(pedir).toHaveBeenCalled());

    expect(alPedir).toEqual([["", '{"codigo":"abc-inventado"}']]);
    detener();
  });
});

describe("el código apartado antes de que arranque Next", () => {
  test("se borra de la dirección y se entrega una sola vez", () => {
    const { ventana, location, estado } = ventanaFalsa("#abc-inventado");

    apartarCodigo(ventana);

    expect([location.hash, ventana.history.replaceState]).toEqual(["", expect.anything()]);
    expect(ventana.history.replaceState).toHaveBeenCalledWith(estado, "", "/primera-vez");
    const navegacion = crearNavegacion(ventana);
    expect([navegacion.tomarCodigo(), navegacion.tomarCodigo()]).toEqual(["abc-inventado", null]);
  });

  test.each([
    ["otra página", "/", "#abc"],
    ["sin código", "/primera-vez", "#"],
  ])("en %s no toca nada", (_, pathname, hash) => {
    const { ventana } = ventanaFalsa(hash);

    apartarCodigo({ ...ventana, location: { ...ventana.location, pathname, hash } });

    expect(ventana.history.replaceState).not.toHaveBeenCalled();
    expect(consumirCodigo()).toBeNull();
  });

  test("nunca lanza, y si no pudo borrar no se queda con nada", () => {
    const { ventana } = ventanaFalsa("#abc-inventado");
    vi.mocked(ventana.history.replaceState).mockImplementation(() => {
      throw new Error("inventado");
    });

    expect(() => apartarCodigo(ventana)).not.toThrow();
    expect(consumirCodigo()).toBeNull();
  });
});

describe("otro enlace en la misma pestaña", () => {
  test("si cambia el fragmento, se recarga para leerlo", () => {
    const { ventana, location, llegar } = ventanaFalsa("");
    recargarSiLlegaOtroEnlace(ventana);

    llegar("");
    expect(location.reload).not.toHaveBeenCalled();
    llegar("#otro-inventado");

    expect(location.reload).toHaveBeenCalledTimes(1);
  });

  test("se puede dejar de oír", () => {
    const { ventana, oyentes } = ventanaFalsa("");

    recargarSiLlegaOtroEnlace(ventana)();

    expect(oyentes.size).toBe(0);
  });
});
