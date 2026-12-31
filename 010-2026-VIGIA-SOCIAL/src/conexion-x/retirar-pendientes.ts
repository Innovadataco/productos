/** La única cola de retiros: toma cada fila pendiente, la retira en X y anota cómo quedó. */
import { retirar } from "@/x/oauth";
import type { CredencialesX } from "@/x/transporte";
import type { FilaConPermiso, ResultadoDeRetiro } from "./almacen";
import { abrirDeFila } from "./cifrar-permiso";
import { ajustesOAuth, avisarCorte, claseDe, exigirMismoCliente } from "./comun";
import type { DepsAgente } from "./deps";
import { retiroHecho } from "./transiciones";

/** Tope por ronda: cada retiro puede tardar y los demás pasos esperan. */
export const RETIROS_POR_RONDA = 10;

interface Retiro {
  readonly app: CredencialesX;
  readonly fila: FilaConPermiso;
}

async function retirarEnX(d: DepsAgente, { app, fila }: Retiro): Promise<ResultadoDeRetiro> {
  let tokens;
  try {
    tokens = abrirDeFila(d.cifrador, fila);
  } catch (error) {
    d.registro.warn("no abre el permiso que había que retirar de X", { error: claseDe(error) });
    return "no_abre";
  }
  try {
    const r = await retirar(app, tokens, d.x, ajustesOAuth(d.ajustesX));
    const hecho = retiroHecho(r, fila.accesoVenceEn, d.x.ahora());
    if (!hecho) d.registro.warn("X no confirmó un retiro", { error: "no confirmado" });
    if (hecho) return "hecho";
    // Lo que nunca salió no cuenta: la baja exige un intento de verdad.
    return r.enviado ? "no_confirmado" : "no_enviado";
  } catch (error) {
    d.registro.warn("no se pudo retirar un permiso de X", { error: claseDe(error) });
    return "no_enviado";
  }
}

/** `senal` se mira entre filas: un envío empezado se termina. */
export async function retirarPendientes(d: DepsAgente, senal?: AbortSignal): Promise<void> {
  exigirMismoCliente(d.almacen, d.cifrador);
  if (!d.app) {
    d.registro.warn("faltan las llaves de la app de X: los retiros quedan pendientes");
    return;
  }
  for (let n = 0; n < RETIROS_POR_RONDA && !senal?.aborted; n += 1) {
    const turno = d.nuevoId();
    const fila = await d.almacen.tomarRetiro(turno);
    if (!fila) return;
    const resultado = await retirarEnX(d, { app: d.app, fila });
    try {
      avisarCorte(d, "se abandonó un retiro de X sin confirmar: revisar en X", await d.almacen.terminarRetiro(turno, resultado));
    } catch (error) {
      // El turno vence y se vuelve a retirar, que es seguro.
      d.registro.warn("no se pudo anotar un retiro", { error: claseDe(error) });
    }
  }
}
