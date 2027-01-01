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
 * y lanzaría la consulta entera, con todas las filas del cliente.
 */
function leerSobre(guardado: unknown): Sobre | null {
  if (typeof guardado !== "string") return (guardado ?? null) as Sobre | null;
  try {
    return JSON.parse(guardado) as Sobre;
  } catch {
    return null;
  }
}

const consultarVivas = (tx: Transaccion, clienteId: string) => tx.$queryRaw<FilaBase[]>`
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
  FROM x_autorizacion AS a WHERE a.cliente_id = ${clienteId}::text::uuid AND a.estado <> 'cerrada' ORDER BY a.orden`;

/** Las del cliente que no están cerradas, en el orden en que se crearon. */
export const filasVivas = async (tx: Transaccion, clienteId: string): Promise<FilaBase[]> =>
  (await consultarVivas(tx, clienteId)).map((f) => ({ ...f, permisoSobre: leerSobre(f.permisoSobre) }));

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
