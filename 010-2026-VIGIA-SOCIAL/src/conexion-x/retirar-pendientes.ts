/** La única cola de retiros: toma cada fila pendiente, la retira en X y anota cómo quedó. */
import { retirar } from "@/x/oauth";
import type { CredencialesX } from "@/x/transporte";
import type { FilaConPermiso } from "./almacen";
import { ajustesOAuth, claseDe } from "./comun";
import type { DepsAgente } from "./deps";
import { retiroHecho } from "./transiciones";

/** Tope por ronda: cada retiro puede tardar y los demás pasos esperan. */
export const RETIROS_POR_RONDA = 10;

async function retirarEnX(d: DepsAgente, app: CredencialesX, fila: FilaConPermiso): Promise<boolean> {
  try {
    const tokens = d.cifrador.abrirPermiso(fila.id, fila.permisoSobre);
    const r = await retirar(app, tokens, d.x, ajustesOAuth(d.ajustesX));
    return retiroHecho(r, fila.accesoVenceEn, d.x.ahora());
  } catch (error) {
    d.registro.warn("no se pudo retirar un permiso de X", { error: claseDe(error) });
    return false;
  }
}

export async function retirarPendientes(d: DepsAgente): Promise<void> {
  if (!d.app) {
    d.registro.warn("faltan las llaves de la app de X: los retiros quedan pendientes");
    return;
  }
  for (let n = 0; n < RETIROS_POR_RONDA; n += 1) {
    const turno = d.nuevoId();
    const fila = await d.almacen.tomarRetiro(turno);
    if (!fila) return;
    const hecho = await retirarEnX(d, d.app, fila);
    try {
      await d.almacen.terminarRetiro(turno, hecho);
    } catch (error) {
      // El turno vence y se vuelve a retirar, que es seguro.
      d.registro.warn("no se pudo anotar un retiro", { error: claseDe(error) });
    }
  }
}
