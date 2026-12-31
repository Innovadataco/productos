import "server-only";
import type { Transaccion } from "@/db/con-cliente";
import type { CargaAhora, RespuestaSugerida } from "./cuerpos";

/**
 * El único lugar donde las rutas y la página toman los datos de «Ahora», con las firmas del contrato 6a-6b (§3).
 * PROVISIONAL: mientras no exista `src/ahora/leer-ahora`, falla. No inventa datos ni dice que falta conectar X.
 * `lector.candado.test.ts` queda en rojo hasta que este archivo solo reexporte los dos de `src/ahora/`.
 */
export async function leerAhora(_tx: Transaccion, _o: { readonly ahora: Date }): Promise<CargaAhora> {
  throw new Error("«Ahora» todavía no tiene lector");
}

export async function responderSugerida(
  _tx: Transaccion,
  _o: { readonly opcionId: string; readonly ahora: Date },
): Promise<RespuestaSugerida> {
  throw new Error("«Ahora» todavía no tiene lector");
}
