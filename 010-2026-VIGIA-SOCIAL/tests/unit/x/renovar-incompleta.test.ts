/** Si X no manda renovación nueva, la previa puede seguir viva: también se retira. */
import { describe, expect, test } from "vitest";
import { ErrorXCanjeIncompleto, ErrorXRenovacionIncompleta } from "@/x/errores";
import { canjear, renovar } from "@/x/oauth";
import { Secreto } from "@/x/secreto";
import { APP, fallo, montar, PREVIA, respuestaToken } from "./apoyo/oauth-simulado";

const revocado = { cuerpo: { revoked: true } };

describe("renovación incompleta", () => {
  test.each([
    ["sin renovación", { refresh_token: undefined }, ["renovacion-vieja", "acceso-nuevo"]],
    ["sin acceso", { access_token: undefined }, ["renovacion-nueva", "acceso-viejo"]],
    ["sin vida", { expires_in: undefined }, ["renovacion-nueva", "acceso-nuevo"]],
    ["sin nada", { access_token: undefined, refresh_token: undefined }, ["renovacion-vieja", "acceso-viejo"]],
  ])("%s: retira lo llegado y, donde falte, lo previo", async (_nombre, cambios, retirados) => {
    const x = montar({ cuerpo: respuestaToken(cambios) }, revocado, revocado);
    const error = await fallo(renovar(APP, PREVIA, x.d));
    expect(error).toBeInstanceOf(ErrorXRenovacionIncompleta);
    expect((error as ErrorXRenovacionIncompleta).retirados).toBe(true);
    expect(x.retirados()).toEqual(retirados);
  });
});

/** El sobre tiene tope en la base: un token que no quepa no se guarda, se retira. */
describe("un token demasiado largo", () => {
  const LARGO = "r".repeat(4097);
  const canjea = (x: ReturnType<typeof montar>) =>
    canjear(APP, new Secreto("codigo-x"), new Secreto("verificador-x"), x.d);

  test.each(["access_token", "refresh_token"])("justo en el tope se acepta (%s)", async (campo) => {
    const x = montar({ cuerpo: respuestaToken({ [campo]: "t".repeat(4096) }) });
    await expect(renovar(APP, PREVIA, x.d)).resolves.toBeDefined();
    expect(x.retirados()).toEqual([]);
  });

  test.each([
    ["uno más", "t".repeat(4097)],
    // Lo que cuenta es lo que ocupa escrito: un carácter de control son seis bytes.
    ["pocos caracteres que ocupan de más", "\u0001".repeat(683)],
  ])("en la renovación, %s: incompleta y se retira lo llegado", async (_caso, token) => {
    const x = montar({ cuerpo: respuestaToken({ access_token: token }) }, revocado, revocado);
    const error = await fallo(renovar(APP, PREVIA, x.d));
    expect(error).toBeInstanceOf(ErrorXRenovacionIncompleta);
    expect(x.retirados()).toEqual(["renovacion-nueva", token]);
  });

  test("en el canje: incompleto y se retira lo llegado", async () => {
    const x = montar({ cuerpo: respuestaToken({ refresh_token: LARGO }) }, revocado, revocado);
    const error = await fallo(canjea(x));
    expect(error).toBeInstanceOf(ErrorXCanjeIncompleto);
    expect(x.retirados()).toEqual([LARGO, "acceso-nuevo"]);
  });
});
