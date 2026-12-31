/** La fila de `x_autorizacion` como la leen el agente y la baja, y lo que se deduce de ella. */
import type { Sobre } from "@/cifrado/sobre";
import type { Transaccion } from "@/db/con-cliente";
import { ErrorMostrable } from "@/errores";
import type { Permiso } from "@/x/permisos";
import type { FilaConPermiso } from "./almacen";
import type { MotivoX } from "./contrato";
import type { EstadoFila } from "./tipos";

export interface FilaBase {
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

/** Las del cliente que no están cerradas, en el orden en que se crearon. */
export const filasVivas = (tx: Transaccion, clienteId: string) => tx.$queryRaw<FilaBase[]>`
  SELECT a.id::text AS id, a.estado, a.motivo, a.permiso_sobre AS "permisoSobre", a.llave_version AS "llaveVersion",
    a.permisos, a.acceso_vence_en AS "accesoVenceEn", a.acceso_emitido_en AS "accesoEmitidoEn",
    a.token_version AS "tokenVersion", a.cuenta_x_id AS "cuentaId", a.cuenta_usuario AS "cuentaUsuario",
    a.cuenta_nombre AS "cuentaNombre", a.vence_en AS "venceEn", a.turno_id::text AS "turnoId",
    a.turno_vence_en AS "turnoVenceEn", a.turno_aplicado::text AS "turnoAplicado",
    a.renovacion_envios::int AS "renovacionEnvios", a.renovacion_rechazos AS "renovacionRechazos", a.intentos,
    a.proximo_en AS "proximoEn", a.retiro_pedido_en AS "retiroPedidoEn", a.retiros_enviados AS "retirosEnviados",
    a.permiso_sobrante AS "permisoSobrante", a.revisar_en_x AS "revisarEnX",
    EXISTS (SELECT 1 FROM x_cuenta AS c WHERE c.cliente_id = a.cliente_id AND c.cuenta_x_id = a.cuenta_x_id
      AND c.es_duena) AS "esDuena"
  FROM x_autorizacion AS a WHERE a.cliente_id = ${clienteId}::text::uuid AND a.estado <> 'cerrada' ORDER BY a.orden`;

export function conPermiso(f: FilaBase): FilaConPermiso {
  const { permisoSobre, llaveVersion, accesoVenceEn, accesoEmitidoEn, permisos } = f;
  if (!permisoSobre || !llaveVersion || !accesoVenceEn || !accesoEmitidoEn || !permisos) {
    throw new ErrorMostrable("La fila de la conexión no tiene el permiso completo.");
  }
  const cuenta = f.cuentaId && f.cuentaUsuario !== null && f.cuentaNombre !== null
    ? { id: f.cuentaId, usuario: f.cuentaUsuario, nombre: f.cuentaNombre }
    : null;
  return Object.freeze({
    id: f.id, estado: f.estado, motivo: f.motivo, permisoSobre, llaveVersion, accesoVenceEn, accesoEmitidoEn,
    permisos, version: f.tokenVersion, cuenta, esDuena: f.esDuena, enviosRenovacion: f.renovacionEnvios,
    intentos: f.intentos,
  });
}
