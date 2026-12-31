import { describe, expect, test } from "vitest";
import * as errores from "@/x/errores";
import { canjear, renovar } from "@/x/oauth";
import { PERMISOS } from "@/x/permisos";
import { Secreto } from "@/x/secreto";
import { APP, CENTINELA, fallo, montar, PREVIA, respuestaToken } from "./apoyo/oauth-simulado";
import { AHORA, type Paso } from "./apoyo/x-simulado";

const canje = (x: ReturnType<typeof montar>) =>
  canjear(APP, new Secreto("codigo-x"), new Secreto("verificador-x"), x.d);
const revocado: Paso = { cuerpo: { revoked: true } };

describe("canjear", () => {
  test("manda el código con su verificador y devuelve los tokens envueltos", async () => {
    const x = montar({ cuerpo: respuestaToken() });
    const a = await canje(x);
    expect(Object.fromEntries(x.peticiones[0]?.cuerpo ?? [])).toEqual({
      grant_type: "authorization_code",
      code: "codigo-x",
      code_verifier: "verificador-x",
      redirect_uri: APP.urlRetorno,
      client_id: APP.idCliente,
    });
    expect(a.acceso.revelar()).toBe("acceso-nuevo");
    expect(a.renovacion.revelar()).toBe("renovacion-nueva");
    expect(a.venceEn).toEqual(new Date(AHORA.getTime() + 7_200_000));
    expect(a.permisos).toEqual(PERMISOS);
  });

  test.each<[string, Paso]>([
    ["un corte", { corte: "ECONNRESET" }],
    ["un 500", { estado: 500, cuerpo: { error: CENTINELA } }],
    ["un 200 ilegible", { texto: `<${CENTINELA}>` }],
  ])("con %s el resultado es incierto y el código no se repite", async (_nombre, paso) => {
    const x = montar(paso);
    const error = await fallo(canje(x));
    expect(error).toBeInstanceOf(errores.ErrorXResultadoIncierto);
    expect((error as errores.ErrorXResultadoIncierto).operacion).toBe("canje");
    expect(x.peticiones).toHaveLength(1);
  });

  test("si la petición no salió, X no está disponible", async () => {
    const x = montar({ corte: "ENOTFOUND" });
    expect(await fallo(canje(x))).toBeInstanceOf(errores.ErrorXNoDisponible);
    expect(x.peticiones).toHaveLength(1);
  });

  test.each<[number, unknown, new (...a: never[]) => Error]>([
    [400, { error: "invalid_grant", error_description: CENTINELA }, errores.ErrorXAutorizacionRechazada],
    [400, { error: "invalid_client" }, errores.ErrorXConfiguracion],
    [401, { title: CENTINELA }, errores.ErrorXConfiguracion],
    [400, { error: "invalid_request" }, errores.ErrorXPeticionRechazada],
    [429, {}, errores.ErrorXLimite],
  ])("un %s con %j da su propio error", async (estado, cuerpo, clase) => {
    const x = montar({ estado, cuerpo });
    expect(await fallo(canje(x))).toBeInstanceOf(clase);
    expect(x.peticiones).toHaveLength(1);
  });

  test.each([
    ["uno de más", "tweet.read users.read offline.access tweet.write"],
    ["ninguno declarado", undefined],
    ["uno de menos", "tweet.read users.read"],
  ])("con permisos indebidos (%s) retira ambos tokens y rechaza", async (_nombre, scope) => {
    const x = montar({ cuerpo: respuestaToken({ scope }) }, revocado, revocado);
    const error = await fallo(canje(x));
    expect(error).toBeInstanceOf(errores.ErrorXPermisosIndebidos);
    expect((error as errores.ErrorXPermisosIndebidos).retirados).toBe(true);
    expect(x.retirados()).toEqual(["renovacion-nueva", "acceso-nuevo"]);
  });

  test("si el retiro falla, lo dice", async () => {
    const rechazo: Paso = { estado: 400, cuerpo: {} };
    const x = montar({ cuerpo: respuestaToken({ scope: "dm.write" }) }, rechazo, rechazo);
    const error = await fallo(canje(x));
    expect((error as errores.ErrorXPermisosIndebidos).retirados).toBe(false);
  });

  test.each([
    { access_token: undefined },
    { refresh_token: "" },
    { expires_in: "7200" },
    { expires_in: -1 },
  ])("una respuesta incompleta (%j) retira lo que llegó y lo dice", async (cambios) => {
    const x = montar({ cuerpo: respuestaToken(cambios) }, revocado, revocado);
    const error = await fallo(canje(x));
    expect(error).toBeInstanceOf(errores.ErrorXCanjeIncompleto);
    expect((error as errores.ErrorXCanjeIncompleto).retirados).toBe(true);
    expect(x.retirados().length).toBeGreaterThan(0);
  });

  test("incompleta y con el retiro fallido, no lo calla", async () => {
    const x = montar({ cuerpo: respuestaToken({ refresh_token: undefined }) }, { estado: 400, cuerpo: {} });
    const error = await fallo(canje(x));
    expect(error).toBeInstanceOf(errores.ErrorXCanjeIncompleto);
    expect((error as errores.ErrorXCanjeIncompleto).retirados).toBe(false);
  });

  test("incompleta sin ningún token no afirma que haya retirado nada", async () => {
    const x = montar({ cuerpo: respuestaToken({ access_token: undefined, refresh_token: undefined }) });
    const error = await fallo(canje(x));
    expect(error).toBeInstanceOf(errores.ErrorXCanjeIncompleto);
    expect((error as errores.ErrorXCanjeIncompleto).retirados).toBe(false);
    expect(error.message).toContain("no consta");
    expect(x.peticiones).toHaveLength(1);
  });

  test("con una urlRetorno insegura el código no sale", async () => {
    const x = montar({ cuerpo: respuestaToken() });
    const app = { ...APP, urlRetorno: "http://vigia.example/retorno" };
    const promesa = canjear(app, new Secreto("codigo-x"), new Secreto("verificador-x"), x.d);
    expect(await fallo(promesa)).toBeInstanceOf(errores.ErrorXConfiguracion);
    expect(x.peticiones).toEqual([]);
  });

  test.each<[string, Paso]>([
    ["null", { texto: "null" }],
    ["vacío", { cuerpo: {} }],
    ["con permisos de más", { cuerpo: { scope: "tweet.write", expires_in: 7200 } }],
  ])("un 200 sin ningún token (%s) es canje incompleto, no permisos", async (_nombre, paso) => {
    const x = montar(paso);
    const error = await fallo(canje(x));
    expect(error).toBeInstanceOf(errores.ErrorXCanjeIncompleto);
    expect((error as errores.ErrorXCanjeIncompleto).retirados).toBe(false);
    expect(x.peticiones).toHaveLength(1);
  });

  test("un 302 no es éxito ni se sigue", async () => {
    const x = montar({ estado: 302, cabeceras: { location: "https://otro.example/" }, cuerpo: respuestaToken() });
    expect(await fallo(canje(x))).toBeInstanceOf(errores.ErrorXPeticionRechazada);
    expect([x.peticiones.length, x.rechazadas]).toEqual([1, []]);
  });
});

describe("canjear y renovar: reloj y ajustes", () => {
  const conRelojQueAvanza = (x: ReturnType<typeof montar>) => {
    let ahora = AHORA.getTime();
    const fetch: typeof globalThis.fetch = (entrada, opciones) => ((ahora += 5_000), x.fetch(entrada, opciones));
    return { ...x.d, fetch, ahora: () => new Date(ahora) };
  };
  const desdeAntes = new Date(AHORA.getTime() + 7_200_000);

  test("venceEn se cuenta desde antes de enviar", async () => {
    const x = montar({ cuerpo: respuestaToken() });
    const a = await canjear(APP, new Secreto("codigo-x"), new Secreto("verificador-x"), conRelojQueAvanza(x));
    expect(a.venceEn).toEqual(desdeAntes);
    const y = montar({ cuerpo: respuestaToken() });
    expect((await renovar(APP, PREVIA, conRelojQueAvanza(y))).venceEn).toEqual(desdeAntes);
  });

  test("un 429 sin cabeceras pide volver tras la espera máxima", async () => {
    const x = montar({ estado: 429 });
    const error = await fallo(canje(x));
    expect((error as errores.ErrorXLimite).volverEn).toEqual(new Date(AHORA.getTime() + 60_000));
  });

  test.each<[Record<string, number>, Paso]>([
    [{ plazoMs: 20 }, { cuelga: true }],
    [{ respuestaMaximaBytes: 10 }, { cuerpo: respuestaToken() }],
  ])("canjear respeta sus ajustes %j", async (ajustes, paso) => {
    const x = montar(paso);
    const promesa = canjear(APP, new Secreto("codigo-x"), new Secreto("verificador-x"), x.d, ajustes);
    expect(await fallo(promesa)).toBeInstanceOf(errores.ErrorXResultadoIncierto);
  });
});
