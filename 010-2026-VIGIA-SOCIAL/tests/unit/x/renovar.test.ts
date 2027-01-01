import { describe, expect, test } from "vitest";
import * as errores from "@/x/errores";
import { renovar, retirar } from "@/x/oauth";
import { PERMISOS } from "@/x/permisos";
import { APP, CENTINELA, fallo, montar, PREVIA, respuestaToken } from "./apoyo/oauth-simulado";
import type { Paso } from "./apoyo/x-simulado";

const revocado: Paso = { cuerpo: { revoked: true } };
const renueva = (x: ReturnType<typeof montar>) => renovar(APP, PREVIA, x.d);

describe("renovar", () => {
  test("devuelve el token de renovación nuevo y no toca la autorización previa", async () => {
    const x = montar({ cuerpo: respuestaToken() });
    const a = await renueva(x);
    expect(Object.fromEntries(x.peticiones[0]?.cuerpo ?? [])).toEqual({
      grant_type: "refresh_token",
      refresh_token: "renovacion-vieja",
      client_id: APP.idCliente,
    });
    expect(a.renovacion.revelar()).toBe("renovacion-nueva");
    expect(a.acceso.revelar()).toBe("acceso-nuevo");
    expect(PREVIA.renovacion.revelar()).toBe("renovacion-vieja");
  });

  test("sin scope conserva los permisos ya validados y no retira nada", async () => {
    const x = montar({ cuerpo: respuestaToken({ scope: undefined }) });
    expect((await renueva(x)).permisos).toEqual(PERMISOS);
    expect(x.peticiones).toHaveLength(1);
  });

  test("con un permiso de más retira y rechaza", async () => {
    const scope = "tweet.read users.read offline.access tweet.write";
    const x = montar({ cuerpo: respuestaToken({ scope }) }, revocado, revocado);
    expect(await fallo(renueva(x))).toBeInstanceOf(errores.ErrorXPermisosIndebidos);
    expect(x.retirados()).toEqual(["renovacion-nueva", "acceso-nuevo"]);
  });

  test("si el permiso de más llega sin tokens nuevos, retira los previos", async () => {
    const cuerpo = { scope: "tweet.write" };
    const x = montar({ cuerpo }, revocado, revocado);
    await fallo(renueva(x));
    expect(x.retirados()).toEqual(["renovacion-vieja", "acceso-viejo"]);
  });

  test.each<[unknown, new (...a: never[]) => Error]>([
    [{ error: "invalid_grant", error_description: CENTINELA }, errores.ErrorXAutorizacionCaducada],
    [{ error: "invalid_client" }, errores.ErrorXConfiguracion],
  ])("un 400 %j tiene su propio error", async (cuerpo, clase) => {
    const x = montar({ estado: 400, cuerpo });
    expect(await fallo(renueva(x))).toBeInstanceOf(clase);
    expect(x.peticiones).toHaveLength(1);
  });

  test.each<[string, Paso]>([
    ["un corte", { corte: "ECONNRESET" }],
    ["un 503", { estado: 503 }],
    ["un 200 ilegible", { texto: CENTINELA }],
  ])("con %s hay un solo envío y el resultado es incierto", async (_nombre, paso) => {
    const x = montar(paso);
    const error = await fallo(renueva(x));
    expect(error).toBeInstanceOf(errores.ErrorXResultadoIncierto);
    expect((error as errores.ErrorXResultadoIncierto).operacion).toBe("renovacion");
    expect(x.peticiones).toHaveLength(1);
  });
});

describe("renovar con respuesta incompleta o redirigida", () => {
  test.each<[Record<string, unknown>, string[]]>([
    [{ refresh_token: undefined }, ["renovacion-vieja", "acceso-nuevo"]],
    [{ access_token: undefined }, ["renovacion-nueva", "acceso-viejo"]],
    [{ expires_in: 0 }, ["renovacion-nueva", "acceso-nuevo"]],
  ])("con %j retira lo llegado y lo dice", async (cambios, esperados) => {
    const x = montar({ cuerpo: respuestaToken(cambios) }, revocado, revocado);
    const error = await fallo(renueva(x));
    expect(error).toBeInstanceOf(errores.ErrorXRenovacionIncompleta);
    expect((error as errores.ErrorXRenovacionIncompleta).retirados).toBe(true);
    expect(x.retirados()).toEqual(esperados);
    expect(x.pistas()).toEqual(["refresh_token", "access_token"]);
    expect(x.rechazadas).toEqual([]);
  });

  test("incompleta y con el retiro fallido, no lo calla", async () => {
    const x = montar({ cuerpo: respuestaToken({ expires_in: 0 }) }, revocado, { estado: 400 });
    const error = await fallo(renueva(x));
    expect((error as errores.ErrorXRenovacionIncompleta).retirados).toBe(false);
  });

  test("incompleta sin ningún token no afirma que haya retirado nada", async () => {
    const x = montar({ cuerpo: {} });
    const error = await fallo(renueva(x));
    expect((error as errores.ErrorXRenovacionIncompleta).retirados).toBe(false);
    expect(x.peticiones).toHaveLength(1);
  });

  test("un 302 no es éxito", async () => {
    const x = montar({ estado: 302, cabeceras: { location: "https://otro.example/" }, cuerpo: respuestaToken() });
    expect(await fallo(renueva(x))).toBeInstanceOf(errores.ErrorXPeticionRechazada);
    expect([x.peticiones.length, x.rechazadas]).toEqual([1, []]);
  });
});

/** Lo que X confirmó de cada uno. */
async function confirmados(d: ReturnType<typeof montar>["d"]) {
  const r = await retirar(APP, PREVIA, d);
  return { renovacion: r.renovacion?.confirmado, acceso: r.acceso?.confirmado };
}

describe("retirar", () => {
  test("una respuesta con estado 0 no es un retiro hecho", async () => {
    const x = montar();
    const d = { ...x.d, fetch: async () => Response.error() };
    expect(await confirmados(d)).toEqual({ renovacion: false, acceso: false });
  });

  test("si la espera falla, ese token da falso y se sigue con el otro", async () => {
    const x = montar({ estado: 503 }, revocado);
    const d = { ...x.d, esperar: async () => Promise.reject(new Error("abortada")) };
    expect(await confirmados(d)).toEqual({ renovacion: false, acceso: true });
    expect(x.peticiones).toHaveLength(2);
  });

  test("cada envío dice a X qué clase de token es: sin ese campo X no lo retira", async () => {
    const x = montar(revocado, revocado);
    await retirar(APP, PREVIA, x.d);
    expect(x.peticiones.map((p) => [...(p.cuerpo ?? [])])).toEqual([
      [["token", "renovacion-vieja"], ["token_type_hint", "refresh_token"], ["client_id", "app-inventada"]],
      [["token", "acceso-viejo"], ["token_type_hint", "access_token"], ["client_id", "app-inventada"]],
    ]);
  });

  test.each<[string, Paso]>([
    ["dice revoked: false", { cuerpo: { revoked: false } }],
    ["no trae revoked", { cuerpo: {} }],
    ["trae revoked sin ser booleano", { cuerpo: { revoked: "true" } }],
    ["no se lee", { texto: "<html>" }],
  ])("un 200 que %s no es un retiro", async (_, paso) => {
    const x = montar(paso, revocado);
    expect(await confirmados(x.d)).toEqual({ renovacion: false, acceso: true });
    expect(x.peticiones).toHaveLength(2);
  });

  test("retira la renovación y el acceso", async () => {
    const x = montar(revocado, revocado);
    expect(await confirmados(x.d)).toEqual({ acceso: true, renovacion: true });
    expect(x.rutas()).toEqual(["/2/oauth2/revoke", "/2/oauth2/revoke"]);
    expect(x.retirados()).toEqual(["renovacion-vieja", "acceso-viejo"]);
  });

  test("si falla el primero, intenta el segundo", async () => {
    const x = montar({ estado: 400 }, revocado);
    expect(await confirmados(x.d)).toEqual({ acceso: true, renovacion: false });
    expect(x.peticiones).toHaveLength(2);
  });

  test("reintenta lo pasajero, esperando entre intentos", async () => {
    const x = montar({ estado: 503 }, { corte: "ECONNRESET" }, revocado, revocado);
    expect(await confirmados(x.d)).toEqual({ acceso: true, renovacion: true });
    expect(x.peticiones).toHaveLength(4);
    expect(x.esperas).toHaveLength(2);
  });

  test("agotados los intentos, dice que no", async () => {
    const x = montar(...Array<Paso>(6).fill({ estado: 500 }));
    expect(await confirmados(x.d)).toEqual({ acceso: false, renovacion: false });
    expect(x.peticiones).toHaveLength(6);
  });

  test.each<[string, Paso, object]>([
    ["un 400 con nombre", { estado: 400, cuerpo: { error: "invalid_request", error_description: CENTINELA } },
      { confirmado: false, estado: 400, error: "invalid_request", salio: true }],
    ["un nombre que no es de la forma esperada", { estado: 400, cuerpo: { error: `${CENTINELA} 123` } },
      { confirmado: false, estado: 400, error: "otro", salio: true }],
    ["un 403 sin cuerpo", { estado: 403, texto: "" }, { confirmado: false, estado: 403, error: "otro", salio: true }],
    ["un 200 sin el campo", { cuerpo: {} }, { confirmado: false, estado: 200, error: null, salio: true }],
    ["un 200 ilegible", { texto: "<html>" }, { confirmado: false, estado: 200, error: null, salio: true }],
    ["confirmado", revocado, { confirmado: true, estado: 200, error: null, salio: true }],
  ])("%s: queda el estado y el nombre del error, nunca la descripción", async (_, paso, esperado) => {
    const x = montar(paso, revocado);
    const r = await retirar(APP, PREVIA, x.d);
    expect(r.renovacion).toEqual(esperado);
    expect(JSON.stringify(r)).not.toContain(CENTINELA);
  });

  test("sin red no salió y no hay estado", async () => {
    const x = montar(...Array<Paso>(6).fill({ corte: "ENOTFOUND" }));
    const nada = { confirmado: false, estado: null, error: null, salio: false };
    expect(await retirar(APP, PREVIA, x.d)).toEqual({ renovacion: nada, acceso: nada });
  });

  test("un corte tras un 503 no borra que salió", async () => {
    const x = montar({ estado: 503 }, { corte: "ENOTFOUND" }, { corte: "ENOTFOUND" }, revocado);
    expect((await retirar(APP, PREVIA, x.d)).renovacion).toMatchObject({ confirmado: false, salio: true });
  });

  test("solo envía lo que se le pide", async () => {
    const x = montar(revocado);
    expect(Object.keys(await retirar(APP, { acceso: PREVIA.acceso }, x.d))).toEqual(["acceso"]);
    expect([x.retirados(), x.pistas()]).toEqual([["acceso-viejo"], ["access_token"]]);
  });
});
