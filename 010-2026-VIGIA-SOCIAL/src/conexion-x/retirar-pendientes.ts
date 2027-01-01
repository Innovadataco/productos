/** La única cola de retiros: toma cada fila pendiente, la retira en X, lo comprueba y anota cómo quedó. */
import { retirar, type ResultadoRetiro } from "@/x/oauth";
import type { CredencialesX } from "@/x/transporte";
import type { FilaConPermiso, ResultadoDeRetiro } from "./almacen";
import { abrirDeFila, type TokensX } from "./cifrar-permiso";
import { comprobarRetiro } from "./comprobar-retiro";
import { ajustesOAuth, avisarCorte, claseDe, exigirMismoCliente } from "./comun";
import { constaDeFila } from "./consta";
import { finDeRetiro, puedeComprobar, trasComprobar, trasEnviar, type Constancia } from "./constancia";
import type { DepsRetiro } from "./deps";

/** Tope por ronda: cada retiro puede tardar y los demás pasos esperan. */
export const RETIROS_POR_RONDA = 10;

interface Retiro {
  readonly app: CredencialesX;
  readonly fila: FilaConPermiso;
}

/** Lo que nunca salió no cuenta: la baja exige un intento de verdad, y manda la renovación, que dura meses. */
const salio = (r: ResultadoRetiro): boolean => (r.renovacion ?? r.acceso)?.salio ?? false;

/** Lo que X ya confirmó no se vuelve a enviar. */
const porConfirmar = (t: TokensX, c: Constancia): Partial<TokensX> => ({
  ...(c.renovacion.en ? {} : { renovacion: t.renovacion }),
  ...(c.acceso.en ? {} : { acceso: t.acceso }),
});

/** Lo último que se supo, se cierre como se cierre: si X lo aceptaba, «revisar en X» se queda corto. */
const seVioVivo = (c: Constancia): boolean =>
  constaDeFila({ estado: "por_retirar", revisarEnX: true, comprobacionEstado: c.comprobacion.estado }) === "vivo";

const QUITAR_LA_APP = "el cliente tiene que quitar la app en X";

function avisar(d: DepsRetiro, fila: FilaConPermiso, c: Constancia): void {
  const fin = finDeRetiro(c, fila.accesoVenceEn, d.x.ahora(), d.ajustes.margenComprobacionMs);
  if (fin === "comprobado") return;
  // Solo estados y nombres de error: nunca la descripción de X.
  const datos = {
    autorizacion: fila.id,
    renovacion: c.renovacion.estado, errorRenovacion: c.renovacion.error,
    acceso: c.acceso.estado, errorAcceso: c.acceso.error,
    comprobacion: c.comprobacion.estado,
  };
  if (fin === "sin_comprobar" && seVioVivo(c)) {
    d.registro.warn(`X mostró el permiso vivo y el acceso venció: ${QUITAR_LA_APP}`, datos);
  } else if (fin === "sin_comprobar") {
    d.registro.warn("X confirmó un retiro que ya no se puede comprobar: revisar en X", datos);
  } else if (c.renovacion.en && c.acceso.en) {
    d.registro.warn("X confirmó un retiro y falta comprobarlo", datos);
  } else {
    d.registro.warn("no consta que X haya retirado un permiso", datos);
  }
}

async function enviarYComprobar(d: DepsRetiro, { app, fila }: Retiro, t: TokensX): Promise<ResultadoDeRetiro> {
  const faltan = porConfirmar(t, fila.constancia);
  const enviados = await retirar(app, faltan, d.x, ajustesOAuth(d.ajustesX));
  let constancia = trasEnviar(fila.constancia, enviados, d.x.ahora());
  const { margenComprobacionMs, esperaComprobacionMs } = d.ajustes;
  const toca = () => puedeComprobar(constancia, fila.accesoVenceEn, d.x.ahora(), margenComprobacionMs);
  try {
    // X puede tardar un momento en dejar de aceptarlo.
    if (toca() && Object.keys(faltan).length > 0) await d.x.esperar(esperaComprobacionMs);
    if (toca()) constancia = trasComprobar(constancia, await comprobarRetiro(d, t.acceso), d.x.ahora());
  } catch (error) {
    // Lo que X ya confirmó se guarda igual.
    d.registro.warn("no se pudo comprobar un retiro", { error: claseDe(error) });
  }
  avisar(d, fila, constancia);
  return { clase: "intentado", salio: salio(enviados), constancia };
}

async function retirarEnX(d: DepsRetiro, r: Retiro): Promise<ResultadoDeRetiro> {
  let tokens;
  try {
    tokens = abrirDeFila(d.cifrador, r.fila);
  } catch (error) {
    d.registro.warn("no abre el permiso que había que retirar de X", { error: claseDe(error) });
    return { clase: "no_abre" };
  }
  try {
    return await enviarYComprobar(d, r, tokens);
  } catch (error) {
    d.registro.warn("no se pudo retirar un permiso de X", { error: claseDe(error) });
    return { clase: "intentado", salio: false, constancia: r.fila.constancia };
  }
}

/**
 * Quien cortó avisa, salvo que la base confirmara el corte y se perdiera la respuesta: la fila lo sigue diciendo. No
 * se sabe cuál fue el caso, así que avisa siempre en el primer intento y un corte normal sale dos veces.
 */
function avisarCorteDelAgente(d: DepsRetiro, fila: FilaConPermiso): void {
  if (fila.motivo !== "renovacion_incierta" || fila.intentos !== 1) return;
  const datos = { autorizacion: fila.id, motivo: fila.motivo };
  d.registro.warn("se retira un permiso que el agente cortó por una renovación sin resolver", datos);
}

/** `senal` se mira entre filas: un envío empezado se termina. */
export async function retirarPendientes(d: DepsRetiro, senal?: AbortSignal): Promise<void> {
  exigirMismoCliente(d.almacen, d.cifrador, d.contador);
  // Sin aviso: el agente ya lo dice al arrancar y esto corre cada pocos segundos.
  if (!d.app) return;
  for (let n = 0; n < RETIROS_POR_RONDA && !senal?.aborted; n += 1) {
    const turno = d.nuevoId();
    const fila = await d.almacen.tomarRetiro(turno);
    if (!fila) return;
    avisarCorteDelAgente(d, fila);
    const resultado = await retirarEnX(d, { app: d.app, fila });
    const ultima = resultado.clase === "intentado" ? resultado.constancia : fila.constancia;
    const abandono = seVioVivo(ultima)
      ? `se abandonó un retiro de X y X mostró el permiso vivo: ${QUITAR_LA_APP}`
      : "se abandonó un retiro de X sin confirmar: revisar en X";
    try {
      avisarCorte(d, abandono, await d.almacen.terminarRetiro(turno, resultado));
    } catch (error) {
      // El turno vence y se vuelve a retirar, que es seguro.
      d.registro.warn("no se pudo anotar un retiro", { error: claseDe(error) });
    }
  }
}
