import { describe, expect, test } from "vitest";
import { responder } from "@/acceso/resultado";

describe("responder", () => {
  test("pone cuerpo, código, cada Set-Cookie por separado y no-store", async () => {
    const respuesta = responder({ codigo: 200, cuerpo: { estado: "entro" }, cookies: ["a=1; Path=/", "b=2; Path=/"] });

    expect(respuesta.status).toBe(200);
    expect(respuesta.headers.get("Cache-Control")).toBe("no-store");
    expect(respuesta.headers.get("Content-Type")).toBe("application/json");
    expect(respuesta.headers.getSetCookie()).toEqual(["a=1; Path=/", "b=2; Path=/"]);
    await expect(respuesta.json()).resolves.toEqual({ estado: "entro" });
  });

  test.each([
    [400, "pedido_invalido"],
    [403, "origen_no_permitido"],
    [429, "ocupado"],
    [503, "no_disponible"],
  ] as const)("un rechazo %i no lleva cookies", async (codigo, estado) => {
    const respuesta = responder({ codigo, cuerpo: { estado }, cookies: [] });

    expect(respuesta.status).toBe(codigo);
    expect(respuesta.headers.get("Cache-Control")).toBe("no-store");
    expect(respuesta.headers.getSetCookie()).toEqual([]);
    await expect(respuesta.json()).resolves.toEqual({ estado });
  });
});
