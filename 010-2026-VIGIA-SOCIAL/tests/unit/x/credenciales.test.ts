/** Renovar y retirar solo piden id y secreto: el agente no conoce ni necesita la URL de retorno. */
import { describe, expect, test } from "vitest";
import { renovar, retirar } from "@/x/oauth";
import { Secreto } from "@/x/secreto";
import type { AppX, CredencialesX } from "@/x/transporte";
import { APP, montar, PREVIA, respuestaToken } from "./apoyo/oauth-simulado";

const CREDENCIALES: CredencialesX = { idCliente: APP.idCliente, secreto: new Secreto("secreto-inventado") };
const revocado = { cuerpo: { revoked: true } };
const basica = `Basic ${Buffer.from(`${APP.idCliente}:secreto-inventado`).toString("base64")}`;

describe("CredencialesX sin URL de retorno", () => {
  test("renueva", async () => {
    const x = montar({ cuerpo: respuestaToken() });
    expect((await renovar(CREDENCIALES, PREVIA, x.d)).acceso.revelar()).toBe("acceso-nuevo");
    expect(x.peticiones[0]?.cabeceras.get("authorization")).toBe(basica);
  });

  test("retira", async () => {
    const x = montar(revocado, revocado);
    expect(await retirar(CREDENCIALES, PREVIA, x.d)).toMatchObject({ acceso: { confirmado: true }, renovacion: { confirmado: true } });
  });

  test("una AppX completa sigue sirviendo como credenciales", () => {
    const app: AppX = APP;
    const credenciales: CredencialesX = app;
    expect(credenciales.idCliente).toBe(APP.idCliente);
  });
});
