/** De la fila a lo que ve la pantalla. Una fila vencida se muestra como quedará cuando el agente pase. */
import { ErrorMostrable } from "@/errores";
import type { ConexionX, CuentaMostrada, MotivoX } from "./contrato";
import type { FilaVisible } from "./tipos";
import { pasoPorVencimiento, vencida } from "./transiciones";

function exigir<T>(valor: T | null): T {
  if (valor === null) throw new ErrorMostrable("La fila de la conexión está incompleta.");
  return valor;
}

/** Sin el id de la cuenta: la pantalla no lo usa. */
function cuentaDe(fila: FilaVisible): CuentaMostrada {
  const { usuario, nombre } = exigir(fila.cuenta);
  return { usuario, nombre };
}

const terminada = (a: "cerrada" | "por_retirar", motivo: MotivoX, revisarEnX: boolean): ConexionX =>
  a === "cerrada" ? { situacion: "desconectada", motivo, revisarEnX } : { situacion: "retirando", motivo };

export function conexionPara(fila: FilaVisible | null, usuarioId: string, ahora: Date): ConexionX {
  if (fila === null) return { situacion: "sin_conectar" };
  const { id, estado } = fila;
  const porVencer = pasoPorVencimiento(estado);
  if (porVencer && vencida(fila.venceEn, ahora)) {
    // Un canje que venció pudo dejar un permiso vivo que nadie tiene.
    return porVencer.a === "cerrada"
      ? terminada("cerrada", porVencer.motivo, true)
      : terminada("por_retirar", porVencer.motivo, false);
  }
  switch (estado) {
    case "canjeando":
    case "identificando":
      return { situacion: "comprobando", id };
    case "por_confirmar":
      return {
        situacion: "por_confirmar",
        id,
        cuenta: cuentaDe(fila),
        venceEn: exigir(fila.venceEn).toISOString(),
        puedeConfirmar: fila.iniciadaPor === usuarioId,
      };
    case "vigente":
      return { situacion: "conectada", id, cuenta: cuentaDe(fila), desde: exigir(fila.confirmadaEn).toISOString() };
    case "por_retirar":
      return terminada("por_retirar", exigir(fila.motivo), fila.revisarEnX);
    case "cerrada":
      return terminada("cerrada", exigir(fila.motivo), fila.revisarEnX);
  }
}
