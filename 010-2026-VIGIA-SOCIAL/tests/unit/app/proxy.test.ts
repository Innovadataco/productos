/** El proxy pone un nonce por pedido y no deja que quien pide traiga el suyo. */
import { getScriptNonceFromHeader } from "next/dist/server/app-render/get-script-nonce-from-header";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, test, vi } from "vitest";
import { config, proxy } from "@/proxy";
import { politicaDeContenido } from "@/seguridad/politica-de-contenido";

const AJENA = "script-src 'nonce-YWplbm8=' 'unsafe-inline'";
const AJENAS = { "content-security-policy": AJENA, "content-security-policy-report-only": AJENA, "x-nonce": "YWplbm8=" };

const pedir = (cabeceras: Record<string, string> = {}, resto: { method?: string; body?: string } = {}) =>
  new NextRequest("http://localhost/primera-vez", { headers: cabeceras, ...resto });

/** Lo que Next le pasa a la ruta: las cabeceras de la lista, y ninguna otra. */
function loQueSigue(respuesta: Response): Map<string, string> {
  const nombres = respuesta.headers.get("x-middleware-override-headers")!.split(",");
  return new Map(nombres.map((n) => [n, respuesta.headers.get(`x-middleware-request-${n}`)!]));
}
const politicaDe = (respuesta: Response) => respuesta.headers.get("content-security-policy")!;

afterEach(() => vi.unstubAllEnvs());

describe("proxy", () => {
  test("la misma política va en la respuesta y en el pedido que sigue a Next", () => {
    const respuesta = proxy(pedir({ cookie: "a=1", origin: "http://localhost" }));
    const nonce = getScriptNonceFromHeader(politicaDe(respuesta))!;

    expect(politicaDe(respuesta)).toBe(politicaDeContenido(nonce, false));
    expect(loQueSigue(respuesta)).toEqual(
      new Map([["content-security-policy", politicaDe(respuesta)], ["cookie", "a=1"], ["origin", "http://localhost"]]),
    );
  });

  test("un nonce distinto en cada pedido, de 16 bytes o más y con la forma que Next lee", () => {
    const nonces = Array.from({ length: 200 }, () => getScriptNonceFromHeader(politicaDe(proxy(pedir()))));

    expect(new Set(nonces).size).toBe(200);
    expect(nonces.every((n) => Buffer.from(n!, "base64").length >= 16)).toBe(true);
  });

  test("lo que traiga quien pide se reemplaza en las tres cabeceras", () => {
    const respuesta = proxy(pedir(AJENAS));
    const sigue = loQueSigue(respuesta);

    expect([...sigue.keys()]).toEqual(["content-security-policy"]);
    expect(sigue.get("content-security-policy")).toBe(politicaDe(respuesta));
    expect(JSON.stringify([...respuesta.headers])).not.toContain("YWplbm8");
    expect(respuesta.headers.has("content-security-policy-report-only")).toBe(false);
  });

  test.each(["production", "test", "", "Development"])("con NODE_ENV=%j no hay unsafe", (entorno) => {
    vi.stubEnv("NODE_ENV", entorno);

    expect(politicaDe(proxy(pedir()))).not.toContain("unsafe-");
  });

  test("en desarrollo, unsafe-eval", () => {
    vi.stubEnv("NODE_ENV", "development");

    expect(politicaDe(proxy(pedir()))).toContain("'unsafe-eval'");
  });

  test("no toca el cuerpo de un POST", async () => {
    const pedido = pedir({ "content-type": "application/json" }, { method: "POST", body: '{"a":"ñ"}' });

    proxy(pedido);

    expect([pedido.bodyUsed, await pedido.text()]).toEqual([false, '{"a":"ñ"}']);
  });
});

describe("a qué rutas se aplica", () => {
  const aplica = (url: string, headers?: Record<string, string>) => unstable_doesMiddlewareMatch({ config, url, headers });

  test.each(["/", "/primera-vez", "/api/salud", "/api/acceso/enlace", "/api/no-existe", "/no-existe", "/_next/image", "/vitrina"])(
    "a %s, sí, también en una precarga",
    (url) => {
      expect([aplica(url), aplica(url, { "next-router-prefetch": "1", purpose: "prefetch" })]).toEqual([true, true]);
    },
  );

  test.each(["/_next/static/chunks/a.js", "/_next/static/media/letra.woff2"])("a %s, no", (url) => {
    expect(aplica(url)).toBe(false);
  });
});
