/**
 * La pieza de permiso que usa la lectura: entrega el acceso vigente y lo renueva. El envío queda anotado antes
 * de salir y el permiso nuevo solo se entrega ya guardado. Ante un fallo devuelve `null`; nunca lanza.
 */
import { sellarPermiso, type PermisoVigente, type PiezaPermiso } from "@/lectura/permiso";
import { renovar, type Autorizacion } from "@/x/oauth";
import type { CredencialesX } from "@/x/transporte";
import type { FilaConPermiso, PermisoCifrado, ResultadoRenovacion } from "./almacen";
import { ajustesOAuth, claseDe, retirarTokens } from "./comun";
import type { DepsAgente } from "./deps";
import { trasRenovar } from "./desenlace";

const GUARDADOS = 3;

const quedaMasDe = (d: DepsAgente, fila: FilaConPermiso, ms: number): boolean =>
  fila.accesoVenceEn.getTime() - d.x.ahora().getTime() > ms;
const versionDe = (fila: FilaConPermiso): string => `${fila.id}:${fila.version}`;
const aviso = (d: DepsAgente, mensaje: string, error: unknown): void =>
  d.registro.warn(mensaje, { error: claseDe(error) });

/** `null` si el acceso ya venció. */
function entregar(d: DepsAgente, fila: FilaConPermiso | null): PermisoVigente | null {
  if (!fila?.cuenta || !quedaMasDe(d, fila, 0)) return null;
  const { acceso } = d.cifrador.abrirPermiso(fila.id, fila.permisoSobre);
  const cuenta = { id: fila.cuenta.id, esDuenoDeLaApp: fila.esDuena };
  return sellarPermiso({ token: acceso, cuenta, version: versionDe(fila) });
}

/** Con la base: la fila nueva quedó si es la siguiente versión y lleva nuestro sobre. */
async function quedoGuardada(d: DepsAgente, previa: FilaConPermiso, p: PermisoCifrado): Promise<boolean> {
  try {
    const fila = await d.almacen.vigente();
    if (fila?.id !== previa.id || fila.version !== previa.version + 1) return false;
    return fila.permisoSobre.ct === p.sobre.ct && fila.permisoSobre.iv === p.sobre.iv;
  } catch (error) {
    aviso(d, "no se pudo comprobar la renovación guardada", error);
    return false;
  }
}

async function guardarConReintentos(d: DepsAgente, turno: string, p: PermisoCifrado): Promise<ResultadoRenovacion | null> {
  for (let n = 1; n <= GUARDADOS; n += 1) {
    try {
      return await d.almacen.guardarRenovacion(turno, p);
    } catch (error) {
      aviso(d, "no se pudo guardar la renovación", error);
    }
  }
  return null;
}

/** Lo que no quedó guardado no se deja vivo. Si nadie pudo guardar, la conexión se cierra. */
async function descartar(
  d: DepsAgente,
  app: CredencialesX,
  turno: string,
  nueva: Autorizacion,
  cerrar: boolean,
): Promise<void> {
  const retirados = await retirarTokens(d, app, nueva);
  if (!retirados) d.registro.warn("no consta que se haya retirado un permiso sin guardar: revisar en X");
  if (!cerrar) return;
  const desenlace = { clase: "cerrar", motivo: "renovacion_incompleta", revisarEnX: !retirados } as const;
  await d.almacen.terminarRenovacion(turno, desenlace);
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
  const r = await guardarConReintentos(d, turno, permiso);
  const guardada = r && r.estado !== "turno_perdido" ? r : null;
  if (!guardada && !(await quedoGuardada(d, tomada, permiso))) {
    await descartar(d, app, turno, nueva, r === null);
    return null;
  }
  if (guardada ? guardada.pudoSobrar : tomada.enviosRenovacion > 1) {
    d.registro.warn("renovación con reintento: en X pudo sobrar un permiso");
  }
  // Pidieron retirar mientras tanto: lo nuevo queda guardado solo para retirarlo.
  if (guardada?.estado === "por_retirar") return null;
  const fila = { ...tomada, permisoSobre: permiso.sobre, accesoVenceEn: nueva.venceEn, version: tomada.version + 1 };
  return entregar(d, fila);
}

async function enviar(d: DepsAgente, fila: FilaConPermiso, app: CredencialesX): Promise<PermisoVigente | null> {
  // Antes de anotar el envío: un sobre que no abre no debe gastarlo.
  const tokens = d.cifrador.abrirPermiso(fila.id, fila.permisoSobre);
  const turno = d.nuevoId();
  const tomada = await d.almacen.tomarRenovacion(turno, fila.version);
  if (!tomada) return null;
  let nueva: Autorizacion;
  try {
    const previa = { ...tokens, venceEn: fila.accesoVenceEn, permisos: fila.permisos };
    nueva = await renovar(app, previa, d.x, ajustesOAuth(d.ajustesX));
  } catch (error) {
    aviso(d, "no se renovó el permiso de X", error);
    await d.almacen.terminarRenovacion(turno, trasRenovar(error));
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

export function crearPiezaPermiso(d: DepsAgente): PiezaPermiso {
  return {
    obtener: (senal) =>
      sinLanzar(d, async () => {
        const fila = await d.almacen.vigente();
        if (!fila) return null;
        if (quedaMasDe(d, fila, d.ajustes.margenRenovacionMs)) return entregar(d, fila);
        // Sin renovar (en espera, otro la hace o falló) sirve el acceso mientras viva.
        return (await intentarRenovar(d, fila, senal)) ?? entregar(d, await d.almacen.vigente());
      }),
    renovar: (rechazada, senal) =>
      sinLanzar(d, async () => {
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
