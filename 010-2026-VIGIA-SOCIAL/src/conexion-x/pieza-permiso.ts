/**
 * La pieza de permiso que usa la lectura: entrega el acceso vigente y lo renueva. El envío queda anotado antes
 * de salir y el permiso nuevo solo se entrega ya guardado. Solo se retira en X lo que consta que no quedó
 * guardado. Ante un fallo devuelve `null`; nunca lanza.
 */
import { sellarPermiso, type PermisoVigente, type PiezaPermiso } from "@/lectura/permiso";
import { renovar, type Autorizacion } from "@/x/oauth";
import type { CredencialesX } from "@/x/transporte";
import type { FilaConPermiso, PermisoCifrado } from "./almacen";
import { abrirDeFila } from "./cifrar-permiso";
import { ajustesOAuth, avisarCorte, claseDe, conReintentos, ESPERAS_GUARDADO_MS, exigirMismoCliente, retirarTokens } from "./comun";
import type { DepsAgente } from "./deps";
import { trasRenovar, type DesenlaceRenovacion } from "./desenlace";

const quedaMasDe = (d: DepsAgente, fila: FilaConPermiso, ms: number): boolean =>
  fila.accesoVenceEn.getTime() - d.x.ahora().getTime() > ms;
const versionDe = (fila: FilaConPermiso): string => `${fila.id}:${fila.version}`;
const aviso = (d: DepsAgente, mensaje: string, error: unknown): void =>
  d.registro.warn(mensaje, { error: claseDe(error) });

/** Nunca más que la mitad de su vida: un acceso corto no se renueva en cada lectura. */
const margenDe = (d: DepsAgente, fila: FilaConPermiso): number =>
  Math.min(d.ajustes.margenRenovacionMs, (fila.accesoVenceEn.getTime() - fila.accesoEmitidoEn.getTime()) / 2);

/** `null` si el acceso ya venció. */
function entregar(d: DepsAgente, fila: FilaConPermiso | null): PermisoVigente | null {
  if (!fila?.cuenta || !quedaMasDe(d, fila, 0)) return null;
  const { acceso } = abrirDeFila(d.cifrador, fila);
  const cuenta = { id: fila.cuenta.id, esDuenoDeLaApp: fila.esDuena };
  return sellarPermiso({ token: acceso, cuenta, version: versionDe(fila) });
}

interface Envio {
  readonly app: CredencialesX;
  readonly turno: string;
  /** La fila tal como quedó al anotar el envío. */
  readonly tomada: FilaConPermiso;
}

async function guardarNueva(d: DepsAgente, e: Envio, nueva: Autorizacion): Promise<PermisoVigente | null> {
  const { app, turno, tomada } = e;
  const permiso: PermisoCifrado = {
    sobre: d.cifrador.cifrarPermiso(tomada.id, nueva),
    llaveVersion: d.cifrador.version,
    accesoVenceEn: nueva.venceEn,
    permisos: nueva.permisos,
  };
  const r = await conReintentos(
    d,
    ESPERAS_GUARDADO_MS,
    () => d.almacen.guardarRenovacion(turno, permiso),
    (error) => aviso(d, "no se pudo guardar la renovación", error),
  );
  // Quizá quedó: retirarlo podría matar lo guardado. El turno vence y el siguiente lo resuelve.
  if (!r) {
    d.registro.warn("no se sabe si la renovación quedó guardada: no se retira; revisar en X");
    return null;
  }
  if (r.estado === "turno_perdido") {
    const confirmado = await retirarTokens(d, app, nueva);
    d.registro.warn(
      confirmado
        ? "X confirmó el retiro de un permiso sin guardar, sin comprobarlo: revisar en X"
        : "no consta que se haya retirado un permiso sin guardar: revisar en X",
    );
    return null;
  }
  if (r.pudoSobrar) d.registro.warn("renovación con reintento: en X pudo sobrar un permiso");
  // Pidieron retirar mientras tanto: lo nuevo queda guardado solo para retirarlo.
  if (r.estado === "por_retirar") return null;
  const cambios = { permisoSobre: permiso.sobre, accesoVenceEn: nueva.venceEn, accesoEmitidoEn: d.x.ahora() };
  return entregar(d, { ...tomada, ...cambios, version: tomada.version + 1 });
}

/** Sin anotarlo quedaría como envío sin resolver y gastaría el reintento. Repetirlo no escribe dos veces. */
async function anotarFin(d: DepsAgente, turno: string, desenlace: DesenlaceRenovacion): Promise<void> {
  const corte = await conReintentos(
    d,
    ESPERAS_GUARDADO_MS,
    () => d.almacen.terminarRenovacion(turno, desenlace),
    (error) => aviso(d, "no se pudo anotar la renovación", error),
  );
  avisarCorte(d, "se cortó una conexión con X", corte);
}

/** Sin envío posible cuenta como rechazo: la espera crece y, tras muchos con el acceso vencido, se corta. */
async function sinEnviar(d: DepsAgente, fila: FilaConPermiso): Promise<null> {
  const turno = d.nuevoId();
  if (await d.almacen.tomarRenovacion(turno, fila.id, fila.version)) {
    await anotarFin(d, turno, { clase: "sin_armar" });
  }
  return null;
}

async function enviar(d: DepsAgente, fila: FilaConPermiso, app: CredencialesX): Promise<PermisoVigente | null> {
  // Antes de anotar el envío: un sobre que no abre no debe gastarlo.
  let tokens;
  try {
    tokens = abrirDeFila(d.cifrador, fila);
  } catch (error) {
    aviso(d, "no se pudo abrir el permiso guardado", error);
    return sinEnviar(d, fila);
  }
  const turno = d.nuevoId();
  const tomada = await d.almacen.tomarRenovacion(turno, fila.id, fila.version);
  if (!tomada) return null;
  let nueva: Autorizacion;
  try {
    const previa = { ...tokens, venceEn: fila.accesoVenceEn, permisos: fila.permisos };
    nueva = await renovar(app, previa, d.x, ajustesOAuth(d.ajustesX));
  } catch (error) {
    aviso(d, "no se renovó el permiso de X", error);
    await anotarFin(d, turno, trasRenovar(error));
    return null;
  }
  return guardarNueva(d, { app, turno, tomada }, nueva);
}

async function intentarRenovar(d: DepsAgente, fila: FilaConPermiso, senal?: AbortSignal) {
  // Renovar no se cancela a medias: si ya está cancelada, no se empieza.
  if (senal?.aborted) return null;
  if (!d.app) {
    d.registro.warn("faltan las llaves de la app de X: no se renueva");
    return null;
  }
  try {
    return await enviar(d, fila, d.app);
  } catch (error) {
    aviso(d, "falló la renovación del permiso de X", error);
    return null;
  }
}

async function sinLanzar(d: DepsAgente, accion: () => Promise<PermisoVigente | null>): Promise<PermisoVigente | null> {
  try {
    return await accion();
  } catch (error) {
    aviso(d, "no se pudo entregar el permiso de X", error);
    return null;
  }
}

/**
 * Vencido el plazo o cortada la señal se responde `null`, pero el trabajo sigue: renovar no se corta a medias, y
 * lo que X conteste se guarda igual.
 */
async function conPlazo(d: DepsAgente, senal: AbortSignal | undefined, trabajo: Promise<PermisoVigente | null>) {
  let soltar = (): void => {};
  const limite = new Promise<null>((resolver) => {
    const rendirse = () => resolver(null);
    const reloj = setTimeout(rendirse, d.ajustes.plazoPiezaMs);
    // Ya cortada antes de empezar no se renueva: se entrega lo que haya.
    const atendida = senal && !senal.aborted ? senal : undefined;
    atendida?.addEventListener("abort", rendirse, { once: true });
    soltar = () => {
      clearTimeout(reloj);
      atendida?.removeEventListener("abort", rendirse);
    };
  });
  try {
    return await Promise.race([trabajo, limite]);
  } finally {
    soltar();
  }
}

export interface PiezaPermisoX extends PiezaPermiso {
  /**
   * Espera lo que la pieza tenga en vuelo. Vencido el plazo, la renovación sigue: el agente llama a esto ANTES de
   * desconectar o salir, o se pierde el permiso nuevo.
   */
  reposo(): Promise<void>;
}

export function crearPiezaPermiso(d: DepsAgente): PiezaPermisoX {
  exigirMismoCliente(d.almacen, d.cifrador);
  const enVuelo = new Set<Promise<unknown>>();
  const acotado = (senal: AbortSignal | undefined, accion: () => Promise<PermisoVigente | null>) => {
    // `sinLanzar` nunca rechaza.
    const trabajo = sinLanzar(d, accion);
    enVuelo.add(trabajo);
    void trabajo.then(() => enVuelo.delete(trabajo));
    return conPlazo(d, senal, trabajo);
  };
  return {
    reposo: async () => {
      while (enVuelo.size > 0) await Promise.all(enVuelo);
    },
    clienteId: d.almacen.clienteId,
    obtener: (senal) =>
      acotado(senal, async () => {
        const fila = await d.almacen.vigente();
        if (!fila) return null;
        if (quedaMasDe(d, fila, margenDe(d, fila))) return entregar(d, fila);
        // Sin renovar (en espera, otro la hace o falló) sirve el acceso mientras viva.
        return (await intentarRenovar(d, fila, senal)) ?? entregar(d, await d.almacen.vigente());
      }),
    renovar: (rechazada, senal) =>
      acotado(senal, async () => {
        const fila = await d.almacen.vigente();
        if (!fila) return null;
        if (versionDe(fila) !== rechazada) return entregar(d, fila);
        const nuevo = await intentarRenovar(d, fila, senal);
        if (nuevo) return nuevo;
        const ahora = await d.almacen.vigente();
        return ahora && versionDe(ahora) !== rechazada ? entregar(d, ahora) : null;
      }),
  };
}
