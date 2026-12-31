/** Si X no manda renovación nueva, la previa puede seguir viva: también se retira. */
import { describe, expect, test } from "vitest";
import { ErrorXRenovacionIncompleta } from "@/x/errores";
import { renovar } from "@/x/oauth";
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
