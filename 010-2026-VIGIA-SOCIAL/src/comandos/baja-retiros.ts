/**
 * Lo que falta por retirar de un cliente que se va a dar de baja:
 * cuándo se deja de esperar, cuándo se niega y por qué.
 */
import { constaDeDetalle } from "@/conexion-x/consta";
import { PAGINA_APPS_X } from "@/conexion-x/contrato";
import type { Transaccion } from "@/db/con-cliente";
import { CONEXION_X_VIVA } from "./baja";

export interface Retiros {
  readonly porRetirar: number;
  /** Conexiones abiertas: después del corte, solo una nueva. */
  readonly abiertas: number;
  /** De las que faltan por retirar: sin un envío, tomadas ahora por el agente y en 2xx. */
  readonly sinEnvio: number;
  readonly enCurso: number;
  readonly vivas: number;
}

export async function mirarRetiros(tx: Transaccion, clienteId: string, ahora: Date): Promise<Retiros> {
  const [cuenta] = await tx.$queryRaw<Retiros[]>`
    SELECT count(*) FILTER (WHERE estado = 'por_retirar')::int AS "porRetirar",
      count(*) FILTER (WHERE estado <> 'por_retirar')::int AS abiertas,
      count(*) FILTER (WHERE estado = 'por_retirar' AND retiros_enviados = 0)::int AS "sinEnvio",
      count(*) FILTER (WHERE estado = 'por_retirar'
        AND turno_vence_en > ${ahora.toISOString()}::text::timestamptz)::int AS "enCurso",
      count(*) FILTER (WHERE estado = 'por_retirar' AND retiro_comprobacion_estado BETWEEN 200 AND 299)::int AS vivas
    FROM x_autorizacion WHERE cliente_id = ${clienteId}::text::uuid AND estado <> 'cerrada'`;
  return cuenta!;
}

export function puedeDejarDeEsperar(r: Retiros, aunqueXNoResponda: boolean): boolean {
  if (r.porRetirar === 0) return true;
  return aunqueXNoResponda && r.sinEnvio === 0 && r.enCurso === 0 && r.vivas === 0;
}

const pendientes = (r: Retiros): string =>
  `La baja no se hizo. Retiros sin terminar: ${r.porRetirar}. Revise que el agente está encendido y sus avisos. ` +
  "Repita la baja: lo que X ya confirmó no se vuelve a enviar.";

const NUEVA = "La baja no se hizo: se abrió una conexión nueva durante la espera. Repita la baja.";
const EN_CURSO = "La baja no se hizo: el agente está terminando un retiro ahora. Repita la baja en unos minutos.";

/** `null`: se puede dar la baja. La opción solo perdona que el retiro no haya terminado. */
export function negativaDe(r: Retiros, aunqueXNoResponda: boolean): string | null {
  if (r.vivas > 0) return CONEXION_X_VIVA;
  if (r.abiertas > 0) return NUEVA;
  // Lo que el agente está anotando puede ser un 2xx: borrar la fila ahora lo perdería.
  if (r.enCurso > 0) return EN_CURSO;
  if (r.sinEnvio > 0) return pendientes(r);
  if (r.porRetirar === 0 || aunqueXNoResponda) return null;
  return `${pendientes(r)} No consta que el retiro haya terminado: ` +
    "si X no va a responder, repita con --aunque-x-no-responda.";
}

/** Lo que la auditoría dice que quedó por revisar en X: igual al dar la baja que al repetirla. */
export async function avisoDeRevision(tx: Transaccion, clienteId: string): Promise<string | undefined> {
  // Una fila por combinación de lo que mira el lector: las bajas y los cierres se acumulan sin fin.
  const filas = await tx.$queryRaw<Array<{ detalle: unknown }>>`
    SELECT jsonb_build_object('revisar_en_x', detalle->'revisar_en_x',
      'comprobacion_estado', detalle->'comprobacion_estado', 'comprobacion_en', min(detalle->>'comprobacion_en')
        FILTER (WHERE jsonb_typeof(detalle->'comprobacion_en') = 'string')) AS detalle
    FROM auditoria WHERE cliente_id = ${clienteId}::text::uuid AND accion = 'X_REVISAR_EN_X'
    GROUP BY detalle->'revisar_en_x', detalle->'comprobacion_estado', jsonb_typeof(detalle->'comprobacion_en')`;
  const consta = filas.map((f) => constaDeDetalle(f.detalle));
  if (consta.includes("vivo")) {
    return `X mostró el permiso vivo: el cliente tiene que quitar la app en X (${PAGINA_APPS_X}).`;
  }
  if (!consta.includes("no_se_sabe")) return undefined;
  return "Revisar en X: no consta que el permiso haya dejado de servir. " +
    `El cliente puede quitar la app (${PAGINA_APPS_X}).`;
}
