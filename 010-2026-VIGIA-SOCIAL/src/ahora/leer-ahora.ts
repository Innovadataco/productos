/** Lo que la pantalla «Ahora» muestra, con la transacción de quien pregunta (`conCliente`). Solo lee. */
import type { Transaccion } from "@/db/con-cliente";
import type { AjusteIlegible, DatosAhora, LecturaAhora } from "@/pantallas/contrato/ahora";
import { leerAjusteIlegible } from "./ajuste";
import { cargar, type Cargado, type OpcionesAhora } from "./cargar";
import { horasDe, mensajeDe } from "./mensaje";

export type CargaAhora =
  | { readonly tipo: "datos"; readonly datos: DatosAhora }
  /** Solo «nunca he leído nada». */
  | { readonly tipo: "sin_datos"; readonly lectura: LecturaAhora; readonly ajuste?: AjusteIlegible };

export function cargaDe(
  { resumen, regla, lectura, pendientes, haLeido }: Cargado,
  ajuste: AjusteIlegible | undefined,
): CargaAhora {
  const aviso = ajuste ? { ajuste } : {};
  if (!haLeido) return { tipo: "sin_datos", lectura, ...aviso };
  const datos = { mensaje: mensajeDe(resumen, regla), horas: horasDe(resumen, regla), lectura, pendientes, ...aviso };
  return { tipo: "datos", datos };
}

export async function leerAhora(tx: Transaccion, o: OpcionesAhora): Promise<CargaAhora> {
  const cargado = await cargar(tx, o);
  return cargaDe(cargado, await leerAjusteIlegible(tx, o.entorno, cargado.resumen.configurado));
}
