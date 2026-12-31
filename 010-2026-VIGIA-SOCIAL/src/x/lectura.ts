/**
 * El paso común de toda lectura: reservar, enviar, cerrar la reserva y decidir si se reintenta.
 * Cada intento tiene su propia reserva: una llamada de resultado dudoso ya se dio por gastada.
 */
import type { ClaseDeGasto, ContadorGasto, CuentaPropia, Reserva } from "./contador";
import { ErrorXCancelado, ErrorXConfiguracion, ErrorXSinSaldo } from "./errores";
import { decidir } from "./espera";
import { resolverAjustes, type AjustesX } from "./parametros";
import type { Secreto } from "./secreto";
import { enviarLectura, type DependenciasX, type Intento, type RutaLectura } from "./transporte";

export interface Lector {
  readonly token: Secreto;
  readonly contador: ContadorGasto;
  readonly dependencias: DependenciasX;
  readonly cuentaPropia?: CuentaPropia;
  readonly ajustes?: Partial<AjustesX>;
  /** Por omisión, la consola: `src/x` no importa nada de fuera. */
  readonly registro?: { error(mensaje: string, datos?: Readonly<Record<string, unknown>>): void };
}

export interface PeticionLectura {
  readonly ruta: RutaLectura;
  readonly consulta: URLSearchParams;
  readonly peorCasoMicroUsd: number;
  readonly clase: ClaseDeGasto;
  /** Recibe el cuerpo en crudo: se cobra lo recibido, aunque luego se descarte. */
  readonly costoMicroUsd: (cuerpo: unknown) => number;
  readonly senal?: AbortSignal;
}

const esMonto = (n: number): boolean => Number.isSafeInteger(n) && n >= 0;

function exigirSinCancelar(senal?: AbortSignal): void {
  if (senal?.aborted) throw new ErrorXCancelado();
}

/** `null`: no se sabe contar, y el costo queda dudoso. */
function costoDe(p: PeticionLectura, cuerpo: unknown): number | null {
  try {
    const costo = p.costoMicroUsd(cuerpo);
    if (esMonto(costo)) return costo;
  } catch {
    // No se propaga lo que traiga el cuerpo.
  }
  return null;
}

/**
 * Cierra sin tapar el error de X (un 429 con su hora, un cancelado): la reserva queda abierta, que cuenta como
 * gastada, y del fallo se registra solo la clase.
 */
async function sinTapar(l: Lector, cerrando: () => Promise<void>): Promise<void> {
  try {
    await cerrando();
  } catch (error) {
    const clase = error instanceof Error ? error.name : typeof error;
    (l.registro ?? console).error("no se pudo cerrar la reserva", { error: clase });
  }
}

/**
 * Solo dos casos están decididos; todo lo demás se da por gastado:
 * - se confirma una respuesta 2xx cuyo costo se puede contar;
 * - se libera una petición que no salió o un estado 3xx, 4xx o 5xx (se supone que X no los cobra, por verificar).
 */
async function cerrar(reserva: Reserva, i: Intento, p: PeticionLectura): Promise<void> {
  if (i.clase === "no_salio") return reserva.liberar();
  if (i.clase === "respuesta" && i.estado >= 300 && i.estado < 600) return reserva.liberar();
  if (i.clase === "respuesta" && i.estado >= 200 && i.estado < 300) {
    const costo = costoDe(p, i.cuerpo);
    if (costo !== null) return reserva.confirmar(costo);
  }
  return reserva.darPorGastado();
}

/** Lo que se lanza sabiendo que la petición no salió. */
const noSeEnvio = (error: unknown): boolean =>
  error instanceof ErrorXCancelado || error instanceof ErrorXConfiguracion;

/** Un intento con su reserva. Si el contador falla al cerrarla, queda abierta y cuenta como gastada. */
async function intentar(l: Lector, p: PeticionLectura, a: AjustesX): Promise<Intento> {
  exigirSinCancelar(p.senal);
  const reserva = await l.contador.reservar(p.peorCasoMicroUsd, p.clase);
  if (reserva === null) throw new ErrorXSinSaldo();
  let intento: Intento;
  try {
    exigirSinCancelar(p.senal);
    const opciones = { plazoMs: a.plazoMs, respuestaMaximaBytes: a.respuestaMaximaBytes, senal: p.senal };
    intento = await enviarLectura(l.dependencias, p.ruta, p.consulta, l.token, opciones);
  } catch (error) {
    await sinTapar(l, () => (noSeEnvio(error) ? reserva.liberar() : reserva.darPorGastado()));
    throw error;
  }
  // Con un 2xx el fallo del cierre sí se lanza; con lo demás manda lo que dijo X.
  const entregada = intento.clase === "respuesta" && intento.estado < 300;
  if (entregada) await cerrar(reserva, intento, p);
  else await sinTapar(l, () => cerrar(reserva, intento, p));
  return intento;
}

/** La única espera del conector: cancelada antes o durante, sale como `ErrorXCancelado`. */
export async function esperar(d: DependenciasX, ms: number, senal?: AbortSignal): Promise<void> {
  exigirSinCancelar(senal);
  try {
    await d.esperar(ms, senal);
  } catch (error) {
    exigirSinCancelar(senal);
    throw error;
  }
}

/** Devuelve el cuerpo del 2xx sin validar: quien llama lo pasa por su esquema. */
export async function leerConGasto(l: Lector, p: PeticionLectura): Promise<unknown> {
  const a = resolverAjustes(l.ajustes);
  if (!esMonto(p.peorCasoMicroUsd)) throw new ErrorXConfiguracion();
  const d = l.dependencias;
  for (let numero = 1; ; numero += 1) {
    const intento = await intentar(l, p, a);
    // Ya pagada: se entrega aunque se haya cancelado mientras llegaba.
    if (intento.clase === "respuesta" && intento.estado < 300) return intento.cuerpo;
    exigirSinCancelar(p.senal);
    const decision = decidir(intento, numero, d.ahora(), d.azar(), a);
    if (decision.accion === "fallar") throw decision.error;
    await esperar(d, decision.esperaMs, p.senal);
  }
}
