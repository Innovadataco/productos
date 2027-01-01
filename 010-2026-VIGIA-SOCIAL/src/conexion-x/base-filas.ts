/** La fila de `x_autorizacion` como la leen el agente y la baja, y lo que se deduce de ella. */
import type { Sobre } from "@/cifrado/sobre";
import type { Transaccion } from "@/db/con-cliente";
import type { Permiso } from "@/x/permisos";
import type { FilaConPermiso } from "./almacen";
import { constanciaDe, type FilaDeConstancia } from "./constancia";
import type { MotivoX } from "./contrato";
import type { EstadoFila } from "./tipos";

export interface FilaBase extends FilaDeConstancia {
  readonly id: string;
  readonly estado: EstadoFila;
  readonly motivo: MotivoX | null;
  readonly permisoSobre: Sobre | null;
  readonly llaveVersion: number | null;
  readonly permisos: Permiso[] | null;
  readonly accesoVenceEn: Date | null;
  readonly accesoEmitidoEn: Date | null;
  readonly tokenVersion: number;
  readonly cuentaId: string | null;
  readonly cuentaUsuario: string | null;
  readonly cuentaNombre: string | null;
  readonly venceEn: Date | null;
  readonly turnoId: string | null;
  readonly turnoVenceEn: Date | null;
  readonly turnoAplicado: string | null;
  readonly renovacionEnvios: number;
  readonly renovacionRechazos: number;
  readonly intentos: number;
  readonly proximoEn: Date | null;
  readonly retiroPedidoEn: Date | null;
  readonly retirosEnviados: number;
  readonly permisoSobrante: boolean;
  readonly revisarEnX: boolean;
  /** Solo si la marcada como dueña es la cuenta de esta fila. */
  readonly esDuena: boolean;
}

/**
 * El sobre se lee como texto: hay objetos JSON (un número que no cabe, demasiado hondo) que el conector no convierte,
 * y lanzaría la consulta entera: esa fila taparía la cola del cliente.
 */
function leerSobre(guardado: unknown): Sobre | null {
  if (typeof guardado !== "string") return (guardado ?? null) as Sobre | null;
  try {
    return JSON.parse(guardado) as Sobre;
  } catch {
    return null;
  }
}

const SELECCION = `
  SELECT a.id::text AS id, a.estado, a.motivo, a.permiso_sobre::text AS "permisoSobre", a.llave_version AS "llaveVersion",
    a.permisos, a.acceso_vence_en AS "accesoVenceEn", a.acceso_emitido_en AS "accesoEmitidoEn",
    a.token_version AS "tokenVersion", a.cuenta_x_id AS "cuentaId", a.cuenta_usuario AS "cuentaUsuario",
    a.cuenta_nombre AS "cuentaNombre", a.vence_en AS "venceEn", a.turno_id::text AS "turnoId",
    a.turno_vence_en AS "turnoVenceEn", a.turno_aplicado::text AS "turnoAplicado",
    a.renovacion_envios::int AS "renovacionEnvios", a.renovacion_rechazos AS "renovacionRechazos", a.intentos,
    a.proximo_en AS "proximoEn", a.retiro_pedido_en AS "retiroPedidoEn", a.retiros_enviados AS "retirosEnviados",
    a.permiso_sobrante AS "permisoSobrante", a.revisar_en_x AS "revisarEnX",
    a.retiro_renovacion_en AS "retiroRenovacionEn", a.retiro_renovacion_estado::int AS "retiroRenovacionEstado",
    a.retiro_renovacion_error AS "retiroRenovacionError", a.retiro_acceso_en AS "retiroAccesoEn",
    a.retiro_acceso_estado::int AS "retiroAccesoEstado", a.retiro_acceso_error AS "retiroAccesoError",
    a.retiro_comprobacion_en AS "retiroComprobacionEn", a.retiro_comprobacion_estado::int AS "retiroComprobacionEstado",
    EXISTS (SELECT 1 FROM x_cuenta AS c WHERE c.cliente_id = a.cliente_id AND c.cuenta_x_id = a.cuenta_x_id
      AND c.es_duena) AS "esDuena"
  FROM x_autorizacion AS a WHERE a.cliente_id = $1::text::uuid AND a.estado <> 'cerrada'`;

/**
 * Siempre una sola fila: quien pueda crear miles no debe trabar la cola ni la baja. `condicion` es texto fijo de este
 * archivo; lo variable va en `valores`.
 */
async function primeraViva(
  tx: Transaccion,
  clienteId: string,
  { condicion, orden = " ORDER BY a.orden" }: { readonly condicion: string; readonly orden?: string },
  ...valores: string[]
): Promise<FilaBase | undefined> {
  const sql = `${SELECCION} AND ${condicion}${orden} LIMIT 1`;
  const [fila] = await tx.$queryRawUnsafe<FilaBase[]>(sql, clienteId, ...valores);
  return fila && { ...fila, permisoSobre: leerSobre(fila.permisoSobre) };
}

/** A lo sumo hay una (índice único parcial): sin ordenar, se llega a ella por ese índice. */
export const filaAbierta = (tx: Transaccion, clienteId: string) =>
  primeraViva(tx, clienteId, {
    condicion: "a.estado IN ('canjeando', 'identificando', 'por_confirmar', 'vigente')",
    orden: "",
  });

/** La más antigua por retirar sin turno ajeno ni espera. */
export const filaPorRetirar = (tx: Transaccion, clienteId: string, ahora: Date) =>
  primeraViva(
    tx,
    clienteId,
    {
      condicion: `a.estado = 'por_retirar' AND (a.turno_vence_en IS NULL OR a.turno_vence_en <= $2::text::timestamptz)
    AND (a.proximo_en IS NULL OR a.proximo_en <= $2::text::timestamptz)`,
    },
    ahora.toISOString(),
  );

export const filaPorId = (tx: Transaccion, clienteId: string, id: string) =>
  primeraViva(tx, clienteId, { condicion: "a.id = $2::text::uuid" }, id);

export const filaEnTurno = (tx: Transaccion, clienteId: string, turno: string) =>
  primeraViva(tx, clienteId, { condicion: "a.turno_id = $2::text::uuid" }, turno);

export const filaConTurnoAplicado = (tx: Transaccion, clienteId: string, turno: string) =>
  primeraViva(tx, clienteId, { condicion: "a.turno_aplicado = $2::text::uuid" }, turno);

/**
 * Nunca lanza: dentro de una toma desharía el turno, la misma fila volvería a salir primero y la cola del cliente no
 * avanzaría. Lo que falte sale como un permiso que no abre (versión de llave 0), y la cola lo abandona con su plazo.
 */
export function conPermiso(f: FilaBase): FilaConPermiso {
  const cuenta = f.cuentaId && f.cuentaUsuario !== null && f.cuentaNombre !== null
    ? { id: f.cuentaId, usuario: f.cuentaUsuario, nombre: f.cuentaNombre }
    : null;
  return Object.freeze({
    id: f.id, estado: f.estado, motivo: f.motivo,
    permisoSobre: (f.permisoSobre ?? {}) as Sobre, llaveVersion: f.llaveVersion ?? 0,
    accesoVenceEn: f.accesoVenceEn ?? new Date(0), accesoEmitidoEn: f.accesoEmitidoEn ?? new Date(0),
    permisos: f.permisos ?? [], version: f.tokenVersion, cuenta, esDuena: f.esDuena, enviosRenovacion: f.renovacionEnvios,
    intentos: f.intentos, constancia: constanciaDe(f),
  });
}
