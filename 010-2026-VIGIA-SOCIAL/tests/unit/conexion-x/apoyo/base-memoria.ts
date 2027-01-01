/**
 * La «base» en memoria: las filas de todos los clientes y lo que en PostgreSQL harán los CHECK, el índice
 * único y el disparador (con la misma tabla de transiciones).
 */
import { ENVIOS_MAXIMOS } from "@/conexion-x/renovacion";
import { comprobado, sirve, SIN_CONSTANCIA } from "@/conexion-x/constancia";
import type { MotivoX } from "@/conexion-x/contrato";
import type { IntentoNuevo, PermisoCifrado } from "@/conexion-x/almacen";
import { motivoPermitido, pasoPermitido, pasoPorVencimiento, vencida } from "@/conexion-x/transiciones";
import type { AjustesConexion, EstadoFila, RolX } from "@/conexion-x/tipos";
import { PERMISOS } from "@/x/permisos";
import type { FilaCompleta } from "./escenario";

export interface IntentoGuardado extends IntentoNuevo {
  readonly clienteId: string;
  readonly usuarioId: string;
  readonly venceEn: Date;
}

export interface Cuenta {
  readonly cuentaXId: string;
  readonly esDuena: boolean;
}

const ABIERTAS: readonly EstadoFila[] = ["canjeando", "identificando", "por_confirmar", "vigente"];

export function exigirPermisos({ permisos }: PermisoCifrado): void {
  const exactos = permisos.length === PERMISOS.length && PERMISOS.every((p) => permisos.includes(p));
  if (!exactos) throw new Error("check: permisos");
}

function exigirChecks(f: FilaCompleta): void {
  if (f.renovacionEnvios < 0 || f.renovacionEnvios > ENVIOS_MAXIMOS) throw new Error("check: renovacion_envios");
  if ((f.turnoId === null) !== (f.turnoVenceEn === null)) throw new Error("check: turno");
}

/** Lo que el disparador hace solo al cambiar de estado. */
function alPasar(antes: FilaCompleta, despues: FilaCompleta, rol: RolX, ahora: Date, margenMs: number): FilaCompleta {
  const { comprobacion, renovacion, acceso } = despues.constancia;
  const recienVivo = sirve(comprobacion.estado)
    && (comprobacion.estado !== antes.constancia.comprobacion.estado
      || comprobacion.en?.getTime() !== antes.constancia.comprobacion.en?.getTime());
  if (recienVivo && (renovacion.en || acceso.en)) {
    throw new Error("disparador: si el acceso sirve, lo confirmado no vale");
  }
  const nueva = despues.tokenVersion > antes.tokenVersion;
  if (antes.estado === despues.estado) return nueva ? { ...despues, constancia: SIN_CONSTANCIA } : despues;
  const conserva = antes.estado === "por_retirar";
  const motivo = conserva ? null : despues.motivo;
  const valido =
    pasoPermitido(rol, antes.estado, despues.estado) &&
    motivoPermitido(rol, antes.estado, despues.estado, motivo) &&
    (!conserva || despues.motivo === antes.motivo);
  if (!valido) throw new Error(`disparador: ${rol} ${antes.estado} → ${despues.estado}`);
  const probado = antes.accesoVenceEn !== null && comprobado(despues.constancia, antes.accesoVenceEn, margenMs);
  if (conserva && !despues.revisarEnX && !probado) throw new Error("disparador: retiro sin comprobar");
  if (despues.estado !== "por_retirar") return despues;
  // Los intentos de retiro empiezan de cero: los de identificar no cuentan.
  return { ...despues, venceEn: null, intentos: 0, proximoEn: null, retiroPedidoEn: ahora, retirosEnviados: 0, constancia: SIN_CONSTANCIA };
}

export function crearBase(ahora: () => Date, ajustes: AjustesConexion) {
  const filas = new Map<string, FilaCompleta>();
  const intentos = new Map<string, IntentoGuardado>();
  const cuentas = new Map<string, Cuenta>();

  const deCliente = (clienteId: string): FilaCompleta[] => [...filas.values()].filter((f) => f.clienteId === clienteId);
  const abierta = (clienteId: string) => deCliente(clienteId).find((f) => ABIERTAS.includes(f.estado));

  const insertar = (fila: FilaCompleta): void => {
    if (abierta(fila.clienteId) || filas.has(fila.id)) throw new Error("índice único");
    filas.set(fila.id, Object.freeze(fila));
  };

  const cambiar = (rol: RolX, antes: FilaCompleta, cambios: Partial<FilaCompleta>): FilaCompleta => {
    const despues = Object.freeze(alPasar(antes, { ...antes, ...cambios }, rol, ahora(), ajustes.margenComprobacionMs));
    exigirChecks(despues);
    filas.set(antes.id, despues);
    return despues;
  };

  const cerrar = (rol: RolX, f: FilaCompleta, motivo: MotivoX, revisarEnX: boolean): void => {
    cambiar(rol, f, {
      estado: "cerrada", motivo, revisarEnX, permisoSobre: null, llaveVersion: null, permisos: null, cuenta: null,
      venceEn: null, turnoId: null, turnoVenceEn: null, proximoEn: null,
    });
  };

  /** Mueve lo vencido que ese rol puede mover. Devuelve cuántas filas. */
  const apartar = (rol: RolX, clienteId: string): number => {
    const vencidas = deCliente(clienteId).filter((f) => vencida(f.venceEn, ahora()));
    for (const f of vencidas) {
      const paso = pasoPorVencimiento(f.estado);
      if (!paso) continue;
      if (paso.a === "cerrada") cerrar(rol, f, paso.motivo, true);
      else cambiar(rol, f, { estado: paso.a, motivo: paso.motivo });
    }
    return vencidas.filter((f) => pasoPorVencimiento(f.estado)).length;
  };

  return { ahora, ajustes, filas, intentos, cuentas, deCliente, abierta, insertar, cambiar, cerrar, apartar };
}

export type BaseMemoria = ReturnType<typeof crearBase>;
