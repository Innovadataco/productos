import { inspect } from "node:util";
import { expect } from "vitest";
import type { Autorizacion } from "@/x/oauth";
import { PERMISOS } from "@/x/permisos";
import { Secreto } from "@/x/secreto";
import { AHORA, crearXSimulado, dependencias, type Paso } from "./x-simulado";

export const APP = { idCliente: "app-inventada", urlRetorno: "https://vigia.example/retorno" };
export const CENTINELA = "centinela";

export const respuestaToken = (cambios: Record<string, unknown> = {}) => ({
  token_type: "bearer",
  expires_in: 7200,
  access_token: "acceso-nuevo",
  refresh_token: "renovacion-nueva",
  scope: "tweet.read users.read offline.access",
  ...cambios,
});

export const PREVIA: Autorizacion = Object.freeze({
  acceso: new Secreto("acceso-viejo"),
  renovacion: new Secreto("renovacion-vieja"),
  venceEn: AHORA,
  permisos: PERMISOS,
});

export function montar(...guion: Paso[]) {
  const x = crearXSimulado(guion);
  const rutas = () => x.peticiones.map((p) => p.url.pathname);
  const retirados = () => x.peticiones.filter((p) => p.url.pathname.endsWith("revoke")).map((p) => p.cuerpo?.get("token"));
  const pistas = () =>
    x.peticiones.filter((p) => p.url.pathname.endsWith("revoke")).map((p) => p.cuerpo?.get("token_type_hint"));
  return { ...x, ...dependencias(x.fetch), rutas, retirados, pistas };
}

/** El error que sale, comprobando que no arrastra nada de lo que viajó. */
export async function fallo(promesa: Promise<unknown>): Promise<Error> {
  const error = await promesa.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(Error);
  const salida = inspect(error, { depth: 5 });
  for (const dato of [CENTINELA, "acceso-nuevo", "renovacion-nueva", "renovacion-vieja", "codigo-x"]) {
    expect(salida).not.toContain(dato);
  }
  expect((error as Error).cause).toBeUndefined();
  return error as Error;
}
