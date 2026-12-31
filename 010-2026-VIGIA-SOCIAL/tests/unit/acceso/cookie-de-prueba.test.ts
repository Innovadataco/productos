/** Lo que se prueba en el navegador (tests/e2e/cookie-de-sesion.spec.ts) es exactamente lo que arma la app. */
import { expect, test } from "vitest";
import { cookieDeSesion } from "@/acceso/cookies";
import { cabeceraDeSesion } from "../../apoyo/cookie-de-prueba";

test("la cabecera de prueba es igual a la de la app", () => {
  const ahora = Date.parse("2031-05-04T10:00:00.000Z");
  expect(cabeceraDeSesion("token-inventado", 600)).toBe(
    cookieDeSesion("token-inventado", new Date(ahora + 600_000), ahora),
  );
});
