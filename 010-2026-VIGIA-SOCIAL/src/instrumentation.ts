/** Next llama a `register()` una vez al iniciar el servidor: con un entorno inválido, la web no debe servir. */
import { leerEntorno } from "@/config/entorno";

export function register(): void {
  leerEntorno(process.env);
}
