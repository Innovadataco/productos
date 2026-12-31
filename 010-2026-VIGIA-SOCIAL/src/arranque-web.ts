/**
 * El arranque de la web en Node (lo llama `register()`): con un entorno inválido, sin base o con un rol que no es el
 * esperado, lanza y `register()` termina el proceso. Sin configuración de acceso arranca y lo dice; con ella completa
 * comprueba también la conexión de `VIGIA_URL_INGRESO`.
 */
import { leerConfiguracionDeAcceso, type ConfiguracionDeAcceso } from "@/config/acceso";
import { leerDuracionDeSesion, leerEntorno } from "@/config/entorno";
import { comprobarBaseAlArrancar, comprobarIngresoAlArrancar } from "@/db/arranque";
import { crearRegistro, type Registro } from "@/registro/log";

/**
 * Solo la vitrina exacta fuera de producción arranca sin base (su primer uso se comprueba igual). `next build` fija
 * NODE_ENV en «production», así que un build no puede saltarse la comprobación.
 */
function seSaltaLaBase(): boolean {
  return process.env.VIGIA_VITRINA === "1" && process.env.NODE_ENV !== "production";
}

function anunciarAcceso(registro: Registro, acceso: ConfiguracionDeAcceso): void {
  if (acceso.estado === "falta") {
    registro.warn("acceso sin configurar: la entrada responde 503", { faltan: acceso.variables });
    return;
  }
  // La configuración solo admite http en localhost.
  if (acceso.origen.startsWith("http:")) {
    registro.warn("origen http://localhost: Safari podría no guardar la sesión");
  }
}

export async function arrancarWeb(): Promise<void> {
  const { nivelLog } = leerEntorno(process.env);
  // Se leen aquí para que un valor malo no deje arrancar.
  leerDuracionDeSesion(process.env);
  const acceso = leerConfiguracionDeAcceso(process.env);
  anunciarAcceso(crearRegistro({ nivel: nivelLog }), acceso);
  if (seSaltaLaBase()) return;
  await comprobarBaseAlArrancar("vs010_app");
  if (acceso.estado === "lista") await comprobarIngresoAlArrancar();
}
