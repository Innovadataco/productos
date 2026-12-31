import { describe, expect, test } from "vitest";
import { ErrorXConfiguracion } from "@/x/errores";
import { Secreto } from "@/x/secreto";
import { enviarLectura, enviarOAuth, type OpcionesEnvio, type RutaLectura, type RutaOAuth } from "@/x/transporte";
import { crearXSimulado, dependencias, type Paso } from "./apoyo/x-simulado";

const TOKEN = new Secreto("token-inventado");
const OPCIONES: OpcionesEnvio = { plazoMs: 30, respuestaMaximaBytes: 100 };
const APP = { idCliente: "app-inventada", urlRetorno: "https://vigia.example/retorno" };

function montar(...guion: Paso[]) {
  const x = crearXSimulado(guion);
  return { ...x, d: dependencias(x.fetch).d };
}

const leer = (d: ReturnType<typeof montar>["d"], o: OpcionesEnvio = OPCIONES) =>
  enviarLectura(d, "/2/users/me", new URLSearchParams(), TOKEN, o);

describe("enviarLectura", () => {
  test("un GET a api.x.com con el token, sin seguir redirecciones y sin mutar la consulta", async () => {
    const x = montar({ cuerpo: { data: 1 } });
    const consulta = new URLSearchParams({ max_results: "5" });
    const intento = await enviarLectura(x.d, "/2/users/123/mentions", consulta, TOKEN, OPCIONES);
    expect(intento).toMatchObject({ clase: "respuesta", estado: 200, cuerpo: { data: 1 } });
    expect(x.peticiones).toHaveLength(1);
    expect(x.peticiones[0]?.url.href).toBe("https://api.x.com/2/users/123/mentions?max_results=5");
    expect(x.peticiones[0]?.metodo).toBe("GET");
    expect(x.peticiones[0]?.redirect).toBe("manual");
    expect(x.peticiones[0]?.cabeceras.get("authorization")).toBe("Bearer token-inventado");
    expect(consulta.toString()).toBe("max_results=5");
  });

  test.each([
    "/2/users/me",
    "/2/users/1234567890123456789",
    "/2/users/1/tweets",
    "/2/tweets/search/recent",
    "/2/tweets/search/all",
  ])("admite la ruta %s", async (ruta) => {
    const x = montar({ cuerpo: {} });
    await enviarLectura(x.d, ruta as RutaLectura, new URLSearchParams(), TOKEN, OPCIONES);
    expect(x.peticiones[0]?.url.pathname).toBe(ruta);
  });

  test.each([
    "/2/tweets",
    "/2/users/me/tweets",
    "/2/users/abc",
    "/2/users/12345678901234567890",
    "/2/users/1/likes",
    "/2/users/1/tweets/../../../2/tweets",
    "/2/users/1?x=1",
    "//otro.example/2/users/me",
    "/2/oauth2/token",
  ])("rechaza la ruta %s sin enviar nada", async (ruta) => {
    const x = montar({ cuerpo: {} });
    await expect(
      enviarLectura(x.d, ruta as RutaLectura, new URLSearchParams(), TOKEN, OPCIONES),
    ).rejects.toThrow(ErrorXConfiguracion);
    expect([...x.peticiones, ...x.rechazadas]).toEqual([]);
  });

  test("un 200 que no es JSON es ilegible", async () => {
    const x = montar({ texto: "<html>" });
    expect(await leer(x.d)).toMatchObject({ clase: "ilegible", estado: 200 });
  });

  test("un error sin cuerpo legible sigue siendo respuesta y conserva las cabeceras", async () => {
    const x = montar({ estado: 429, texto: "<html>", cabeceras: { "retry-after": "7" } });
    const intento = await leer(x.d);
    expect(intento).toMatchObject({ clase: "respuesta", estado: 429, cuerpo: undefined });
    expect(intento.clase === "respuesta" && intento.cabeceras.get("retry-after")).toBe("7");
  });

  test.each(["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED"])("con %s la petición no salió", async (corte) => {
    expect(await leer(montar({ corte }).d)).toEqual({ clase: "no_salio" });
  });

  test.each([["ECONNRESET"], [null]])("otro corte (%s) es incierto", async (corte) => {
    expect(await leer(montar({ corte }).d)).toEqual({ clase: "incierto" });
  });

  const alConectar = (code: string) => ({ code, syscall: "connect" });

  test.each<[string, unknown]>([
    ["plazo de conexión", { code: "UND_ERR_CONNECT_TIMEOUT" }],
    ["sin red al conectar", alConectar("ENETUNREACH")],
    ["sin ruta al conectar", alConectar("EHOSTUNREACH")],
    ["varias direcciones, ninguna sale", new AggregateError([alConectar("ENETUNREACH"), { code: "ECONNREFUSED" }])],
  ])("no salió: %s", async (_nombre, causa) => {
    expect(await leer(montar({ causa }).d)).toEqual({ clase: "no_salio" });
  });

  test.each<[string, unknown]>([
    ["ETIMEDOUT, aun al conectar", alConectar("ETIMEDOUT")],
    ["sin red pero no al conectar", { code: "ENETUNREACH", syscall: "read" }],
    ["sin ruta y sin syscall", { code: "EHOSTUNREACH" }],
    [
      "varias direcciones y una dudosa",
      Object.assign(new AggregateError([{ code: "ECONNREFUSED" }, alConectar("ETIMEDOUT")]), { code: "ECONNREFUSED" }),
    ],
    ["un grupo vacío", Object.assign(new AggregateError([]), { code: "ECONNREFUSED" })],
  ])("incierto: %s", async (_nombre, causa) => {
    expect(await leer(montar({ causa }).d)).toEqual({ clase: "incierto" });
  });

  test.each([301, 302, 307, 308])("un %s no se sigue: es una respuesta y el token no va a otro host", async (estado) => {
    const x = montar({ estado, cabeceras: { location: "https://otro.example/robo" } }, { cuerpo: {} });
    expect(await leer(x.d)).toMatchObject({ clase: "respuesta", estado });
    expect(x.peticiones).toHaveLength(1);
    expect(x.rechazadas).toEqual([]);
  });

  test.each(["con espacio", "con\nsalto", "con\r", "eñe", "tab\t", "\u007f"])(
    "un token %j no sale",
    async (valor) => {
      const x = montar({ cuerpo: {} });
      const lectura = enviarLectura(x.d, "/2/users/me", new URLSearchParams(), new Secreto(valor), OPCIONES);
      await expect(lectura).rejects.toThrow(ErrorXConfiguracion);
      expect([...x.peticiones, ...x.rechazadas]).toEqual([]);
    },
  );

  test("si X no contesta, el plazo corta y aborta la petición", async () => {
    const x = montar({ cuelga: true });
    expect(await leer(x.d)).toEqual({ clase: "incierto" });
    expect(x.peticiones[0]?.senal?.aborted).toBe(true);
  });

  test("corta un cuerpo grande aunque no venga content-length", async () => {
    const x = montar({ texto: JSON.stringify({ relleno: "a".repeat(200) }) });
    expect(await leer(x.d)).toMatchObject({ clase: "ilegible", estado: 200 });
  });

  test("el plazo cubre también un cuerpo que nunca termina", async () => {
    expect(await leer(montar({ cuerpoSinFin: true }).d)).toMatchObject({ clase: "ilegible", estado: 200 });
  });

  test("con la señal ya cancelada no envía", async () => {
    const x = montar({ cuerpo: {} });
    expect(await leer(x.d, { ...OPCIONES, senal: AbortSignal.abort() })).toEqual({ clase: "no_salio" });
    expect(x.peticiones).toEqual([]);
  });

  test("cancelar a mitad deja el resultado incierto", async () => {
    const x = montar({ cuelga: true });
    const control = new AbortController();
    const pendiente = leer(x.d, { plazoMs: 10_000, respuestaMaximaBytes: 100, senal: control.signal });
    control.abort();
    expect(await pendiente).toEqual({ clase: "incierto" });
  });
});

describe("enviarOAuth", () => {
  test("un cliente público manda client_id en el cuerpo y no usa Basic", async () => {
    const x = montar({ cuerpo: {} });
    const cuerpo = new URLSearchParams({ token: "t" });
    await enviarOAuth(x.d, "/2/oauth2/revoke", cuerpo, APP);
    const p = x.peticiones[0];
    expect(p?.url.href).toBe("https://api.x.com/2/oauth2/revoke");
    expect(p?.metodo).toBe("POST");
    expect(p?.redirect).toBe("manual");
    expect(p?.cabeceras.get("content-type")).toBe("application/x-www-form-urlencoded");
    expect(p?.cabeceras.get("authorization")).toBeNull();
    expect(p?.cuerpo?.get("client_id")).toBe("app-inventada");
    expect(cuerpo.has("client_id")).toBe(false);
  });

  test("un cliente confidencial usa Basic y no manda client_id", async () => {
    const x = montar({ cuerpo: {} });
    const app = { ...APP, secreto: new Secreto("clave-inventada") };
    await enviarOAuth(x.d, "/2/oauth2/token", new URLSearchParams({ a: "1" }), app);
    const esperado = Buffer.from("app-inventada:clave-inventada").toString("base64");
    expect(x.peticiones[0]?.cabeceras.get("authorization")).toBe(`Basic ${esperado}`);
    expect(x.peticiones[0]?.cuerpo?.has("client_id")).toBe(false);
  });

  test("rechaza una ruta fuera de lista", async () => {
    const x = montar({ cuerpo: {} });
    await expect(
      enviarOAuth(x.d, "/2/tweets" as RutaOAuth, new URLSearchParams(), APP),
    ).rejects.toThrow(ErrorXConfiguracion);
    expect([...x.peticiones, ...x.rechazadas]).toEqual([]);
  });
});
