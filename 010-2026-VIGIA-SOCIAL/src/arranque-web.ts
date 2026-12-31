/**
 * El arranque de la web en Node (lo llama `register()`): con un entorno inválido, sin base o con un rol que no es
 * `vs010_app`, no debe atender. No basta con lanzar: el servidor sigue atendiendo y responde 500, así que aquí se
 * termina el proceso. `VIGIA_URL_INGRESO` no se comprueba: nada en la web la usa todavía y se comprueba en su primer uso.
 */
import { leerEntorno } from "@/config/entorno";
import { comprobarBaseAlArrancar } from "@/db/arranque";

/**
 * Solo la vitrina exacta fuera de producción arranca sin base (su primer uso se comprueba igual). `next build` fija
 * NODE_ENV en «production», así que un build no puede saltarse la comprobación.
 */
function seSaltaLaBase(): boolean {
  return process.env.VIGIA_VITRINA === "1" && process.env.NODE_ENV !== "production";
}

export async function arrancarWeb(): Promise<void> {
  try {
    leerEntorno(process.env);
    if (!seSaltaLaBase()) await comprobarBaseAlArrancar("vs010_app");
  } catch (error) {
    // Los mensajes propios no llevan la URL ni la clave.
    const motivo = error instanceof Error ? error.message : "error desconocido";
    process.stderr.write(`La web no arranca: ${motivo}\n`);
    process.exit(1);
  }
}
