/** Lo que la pantalla «Ahora» muestra, con la transacción de quien pregunta (`conCliente`). Solo lee. */
import type { Transaccion } from "@/db/con-cliente";
import type { DatosAhora, LecturaAhora } from "@/pantallas/contrato/ahora";
import { cargar, type Cargado, type OpcionesAhora } from "./cargar";
import { horasDe, mensajeDe } from "./mensaje";

export type CargaAhora =
  | { readonly tipo: "datos"; readonly datos: DatosAhora }
  /** Solo «nunca he leído nada». */
  | { readonly tipo: "sin_datos"; readonly lectura: LecturaAhora };

export function cargaDe({ resumen, regla, lectura, pendientes, haLeido }: Cargado): CargaAhora {
  if (!haLeido) return { tipo: "sin_datos", lectura };
  const datos = { mensaje: mensajeDe(resumen, regla), horas: horasDe(resumen, regla), lectura, pendientes };
  return { tipo: "datos", datos };
}

export async function leerAhora(tx: Transaccion, o: OpcionesAhora): Promise<CargaAhora> {
  return cargaDe(await cargar(tx, o));
}
