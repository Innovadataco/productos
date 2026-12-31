import { describe, expect, test } from "vitest";
import { comprobarRetorno, prepararAutorizacion } from "@/x/autorizar";
import { ErrorXAutorizacionRechazada, ErrorXConfiguracion } from "@/x/errores";
import { Secreto } from "@/x/secreto";
import { dependencias } from "./apoyo/x-simulado";

const APP = { idCliente: "app-inventada", urlRetorno: "https://vigia.example/retorno" };
const sinRed = (() => Promise.reject(new Error("sin red"))) as typeof globalThis.fetch;

// Vector público del RFC 7636, apéndice B: los 32 bytes y su reto.
const BYTES_RFC = [
  116, 24, 223, 180, 151, 153, 224, 37, 79, 250, 96, 125, 216, 173, 187, 186, 22, 212, 37, 77, 105, 214, 191, 240,
  91, 88, 5, 88, 83, 132, 141, 121,
];

describe("prepararAutorizacion", () => {
  test("arma la URL con S256 y los permisos exactos de lectura", () => {
    const { url, estado, verificador } = prepararAutorizacion(APP, dependencias(sinRed).d);
    const u = new URL(url);
    expect(u.origin + u.pathname).toBe("https://x.com/i/oauth2/authorize");
    expect(Object.fromEntries(u.searchParams)).toMatchObject({
      response_type: "code",
      client_id: "app-inventada",
      redirect_uri: APP.urlRetorno,
      scope: "tweet.read users.read offline.access",
      code_challenge_method: "S256",
      state: estado.revelar(),
    });
    expect([...u.searchParams.keys()]).toHaveLength(7);
    expect(url).not.toContain(verificador.revelar());
  });

  test("el reto es el SHA-256 del verificador, como en el vector del RFC 7636", () => {
    const d = dependencias(sinRed, { bytesAleatorios: () => Uint8Array.from(BYTES_RFC) }).d;
    const { url, verificador } = prepararAutorizacion(APP, d);
    expect(verificador.revelar()).toBe(Buffer.from(BYTES_RFC).toString("base64url"));
    expect(new URL(url).searchParams.get("code_challenge")).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  });

  test("cada preparación trae state y verificador distintos", () => {
    const d = dependencias(sinRed).d;
    const una = prepararAutorizacion(APP, d);
    const otra = prepararAutorizacion(APP, d);
    const valores = [una.estado, una.verificador, otra.estado, otra.verificador].map((s) => s.revelar());
    expect(new Set(valores).size).toBe(4);
    for (const v of valores) expect(v).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  test.each([
    { ...APP, idCliente: "" },
    { ...APP, urlRetorno: "" },
    { ...APP, urlRetorno: "no es una url" },
  ])("rechaza una app mal configurada: %j", (app) => {
    expect(() => prepararAutorizacion(app, dependencias(sinRed).d)).toThrow(ErrorXConfiguracion);
  });
});

describe("urlRetorno", () => {
  const preparar = (urlRetorno: string) => () => prepararAutorizacion({ ...APP, urlRetorno }, dependencias(sinRed).d);

  test.each([
    "https://vigia.example/retorno",
    "http://localhost:5011/retorno",
    "http://127.0.0.1:5011/retorno",
    "http://[::1]:5011/retorno",
  ])("admite %s", (url) => {
    expect(preparar(url)).not.toThrow();
  });

  test.each([
    "http://vigia.example/retorno",
    "http://localhost.vigia.example/retorno",
    "http://127.0.0.1.vigia.example/retorno",
    "http://localhost@vigia.example/retorno",
    "ftp://localhost/retorno",
    "vigia://retorno",
    "https://vigia.example/retorno#trozo",
    "https://vigia.example/retorno#",
    "https://usuario@vigia.example/retorno",
    "https://usuario:clave@vigia.example/retorno",
    "http://usuario@localhost/retorno",
    "https://:clave@vigia.example/retorno",
  ])("rechaza %s", (url) => {
    expect(preparar(url)).toThrow(ErrorXConfiguracion);
  });
});

describe("comprobarRetorno", () => {
  const ESTADO = new Secreto("estado-inventado");
  const motivo = (consulta: string): string => {
    try {
      comprobarRetorno(new URLSearchParams(consulta), ESTADO);
    } catch (error) {
      if (error instanceof ErrorXAutorizacionRechazada) return error.motivo;
      throw error;
    }
    return "aceptado";
  };

  test("devuelve el código envuelto", () => {
    const codigo = comprobarRetorno(new URLSearchParams("state=estado-inventado&code=codigo-x"), ESTADO);
    expect(codigo.revelar()).toBe("codigo-x");
  });

  test("el state se mira antes que el error", () => {
    expect(motivo("state=ajeno&error=access_denied")).toBe("estado_ajeno");
    expect(motivo("error=access_denied")).toBe("estado_ajeno");
    expect(motivo("state=estado-inventado&error=access_denied")).toBe("denegada");
  });

  test.each([
    ["code=c", "estado_ajeno"],
    ["state=&code=c", "estado_ajeno"],
    ["state=corto&code=c", "estado_ajeno"],
    ["state=estado-inventadoo&code=c", "estado_ajeno"],
    ["state=estado-inventad%C3%B3&code=c", "estado_ajeno"],
    ["state=estado-inventado&state=estado-inventado&code=c", "estado_ajeno"],
    ["state=estado-inventado", "retorno_invalido"],
    ["state=estado-inventado&code=", "retorno_invalido"],
    ["state=estado-inventado&code=a&code=b", "retorno_invalido"],
    ["state=estado-inventado&error=server_error&code=c", "retorno_invalido"],
  ])("%s se rechaza por %s", (consulta, esperado) => {
    expect(motivo(consulta)).toBe(esperado);
  });
});
