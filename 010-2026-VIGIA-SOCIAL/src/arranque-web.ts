/**
 * El arranque de la web en Node (lo llama `register()`): con un entorno inválido, sin base o con un rol que no es
 * `vs010_app`, lanza y `register()` termina el proceso. `VIGIA_URL_INGRESO` no se comprueba: nada en la web la usa
 * todavía y se comprueba en su primer uso.
 */
import { leerDuracionDeSesion, leerEntorno } from "@/config/entorno";
import { comprobarBaseAlArrancar } from "@/db/arranque";

/**
 * Solo la vitrina exacta fuera de producción arranca sin base (su primer uso se comprueba igual). `next build` fija
 * NODE_ENV en «production», así que un build no puede saltarse la comprobación.
 */
function seSaltaLaBase(): boolean {
  return process.env.VIGIA_VITRINA === "1" && process.env.NODE_ENV !== "production";
}

export async function arrancarWeb(): Promise<void> {
  leerEntorno(process.env);
  // Nadie abre sesiones todavía: se lee para que un valor malo no deje arrancar.
  leerDuracionDeSesion(process.env);
  if (!seSaltaLaBase()) await comprobarBaseAlArrancar("vs010_app");
}
