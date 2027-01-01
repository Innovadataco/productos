/** De la fila a lo que ve la pantalla. Una fila vencida se muestra como quedará cuando el agente pase. */
import { ErrorMostrable } from "@/errores";
import type { ConexionMostradaX, CuentaMostrada, MotivoX } from "./contrato";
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

const terminada = (a: "cerrada" | "por_retirar", motivo: MotivoX, revisarEnX: boolean): ConexionMostradaX => ({
  situacion: a === "cerrada" ? "desconectada" : "retirando",
  motivo,
  revisarEnX,
});

export function conexionPara(fila: FilaVisible | null, usuarioId: string, ahora: Date): ConexionMostradaX {
  if (fila === null) return { situacion: "sin_conectar" };
  const { id, estado, revisarEnX } = fila;
  const porVencer = pasoPorVencimiento(estado);
  if (porVencer && vencida(fila.venceEn, ahora)) {
    // Un canje que venció pudo dejar un permiso vivo que nadie tiene.
    return porVencer.a === "cerrada"
      ? terminada("cerrada", porVencer.motivo, true)
      : terminada("por_retirar", porVencer.motivo, revisarEnX);
  }
  switch (estado) {
    case "canjeando":
    case "identificando":
      // En «canjeando» la web no tiene cómo retirar: todavía no hay permiso guardado.
      return {
        situacion: "comprobando",
        id,
        puedeRechazar: estado === "identificando" && fila.iniciadaPor === usuarioId,
        revisarEnX,
      };
    case "por_confirmar":
      return {
        situacion: "por_confirmar",
        id,
        cuenta: cuentaDe(fila),
        venceEn: exigir(fila.venceEn).toISOString(),
        puedeConfirmar: fila.iniciadaPor === usuarioId,
        revisarEnX,
      };
    case "vigente":
      return {
        situacion: "conectada",
        id,
        cuenta: cuentaDe(fila),
        desde: exigir(fila.confirmadaEn).toISOString(),
      };
    case "por_retirar":
      return terminada("por_retirar", exigir(fila.motivo), revisarEnX);
    case "cerrada":
      return terminada("cerrada", exigir(fila.motivo), revisarEnX);
  }
}
