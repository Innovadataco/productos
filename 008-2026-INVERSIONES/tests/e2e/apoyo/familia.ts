/**
 * Apoyo de los e2e de /operar (D-039 fase 1): un familiar ficticio dado de alta por el camino real (emitirAccesoFamiliar, el mismo del comando de Jelk), con su clave y su TOTP,
 * ya dentro del tablero. Desde la fase 1 el dueño ve solo la zona de decisión; la pantalla práctica de siempre (titular, resumen, «Su plan dice», dónde mirar, tabla de ±2 %,
 * modo y detalle) es la de la FAMILIA, y los e2e que la miran entran con esta cuenta. Todo inventado. No es una prueba.
 */
import { expect, type Page, type TestInfo } from "@playwright/test";
import { emitirAccesoFamiliar } from "../../../src/auth/familia";
import { baseE2E, sufijo } from "../cuentas";
import { enrolarEnPagina, pasarClave, type CuentaConTotp } from "../sesion";

export async function iniciarSesionFamiliar(page: Page, info: TestInfo, prefijo = "familiar"): Promise<CuentaConTotp> {
  const cuenta = { email: `${prefijo}-${sufijo(info)}@ejemplo.invalid`, clave: `clave-ficticia-${prefijo}-e2e` };
  const { token } = await emitirAccesoFamiliar(baseE2E(), { email: cuenta.email, ahora: new Date() });
  await page.goto("about:blank");
  await page.goto(`/definir-clave#t=${token}&u=${encodeURIComponent(cuenta.email)}`);
  await page.getByLabel("Contraseña nueva").fill(cuenta.clave);
  await page.getByLabel("Repita la contraseña").fill(cuenta.clave);
  await page.getByRole("button", { name: "Definir contraseña" }).click();
  await expect(page.getByRole("main").getByRole("status")).toContainText("Contraseña definida");
  await pasarClave(page, cuenta, "/totp/enrolar");
  return enrolarEnPagina(page, cuenta);
}
