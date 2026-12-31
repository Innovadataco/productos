/**
 * Lo que el tiempo le hace al análisis. Al vencer la publicación se corta el vínculo: quedan las etiquetas, el modelo y
 * la hora sin minutos. Pasados los días de retención quedan solo totales por día. Las dos toman el candado del
 * cliente; si ya no está activo, no hacen nada.
 */
import type { Transaccion } from "@/db/con-cliente";
import { pedirCandado } from "./candado";

export interface Corte {
  readonly ahora: Date;
  /** La del cliente, IANA. */
  readonly zona: string;
  /** Cuántas filas como mucho en esta pasada. */
  readonly maximo: number;
}

export interface PasoATotales extends Corte {
  /** Cuántos días dura una clasificación. */
  readonly dias: number;
}

export interface Vencidas {
  /** Filas a las que se les cortó el vínculo: con ellas se sabe si el lote salió lleno. */
  readonly cortadas: number;
  /** De ellas, las que se fueron sin analizar o sin revisar. */
  readonly vencidas: number;
}

/**
 * Va en la transacción que borra las publicaciones vencidas, después de borrarlas. Corta solo lo que ya no tiene
 * publicación: si siguiera guardada, volvería a encolarse y se contaría dos veces.
 */
export async function vencer(tx: Transaccion, { ahora, zona, maximo }: Corte): Promise<Vencidas> {
  if (!(await pedirCandado(tx))) return { cortadas: 0, vencidas: 0 };
  const instante = ahora.toISOString();
  const [fila] = await tx.$queryRaw<Vencidas[]>`
    WITH cortadas AS (
      UPDATE analisis_mencion SET
        estado = CASE WHEN estado IN ('pendiente', 'por_revisar') THEN 'vencida' ELSE estado END,
        cerrada_en = date_trunc('hour', COALESCE(CASE WHEN estado <> 'por_revisar' THEN cerrada_en END,
          ${instante}::text::timestamptz), ${zona}::text),
        creada_en = date_trunc('hour', creada_en, ${zona}::text),
        publicacion_id = NULL, leida_en = NULL, vence_en = NULL, ultimo_intento_en = NULL, proximo_en = NULL,
        turno_id = NULL, turno_vence_en = NULL, motivo = NULL, contexto = NULL, duracion_ms = NULL, fallos_propios = 0
      WHERE id IN (SELECT a.id FROM analisis_mencion a
        WHERE a.publicacion_id IS NOT NULL AND a.vence_en <= ${instante}::text::timestamptz
          AND NOT EXISTS (SELECT 1 FROM publicacion p WHERE p.cliente_id = a.cliente_id AND p.id = a.publicacion_id)
        ORDER BY a.vence_en LIMIT ${maximo}::int)
      RETURNING estado)
    SELECT count(*)::int AS cortadas, count(*) FILTER (WHERE estado = 'vencida')::int AS vencidas FROM cortadas`;
  return { cortadas: fila?.cortadas ?? 0, vencidas: fila?.vencidas ?? 0 };
}

/** Suma y borra en una sola sentencia: un corte no pierde ni duplica. Devuelve cuántas filas pasó. */
export async function pasarATotales(tx: Transaccion, { ahora, dias, zona, maximo }: PasoATotales): Promise<number> {
  if (!(await pedirCandado(tx))) return 0;
  const [fila] = await tx.$queryRaw<Array<{ pasadas: number }>>`
    WITH idas AS (
      DELETE FROM analisis_mencion WHERE id IN (SELECT id FROM analisis_mencion
        WHERE publicacion_id IS NULL
          AND creada_en <= ${ahora.toISOString()}::text::timestamptz - ${dias}::int * interval '24 hours'
        ORDER BY creada_en LIMIT ${maximo}::int)
      RETURNING cliente_id, (creada_en AT TIME ZONE ${zona}::text)::date AS dia, estado, COALESCE(postura, '') AS postura,
        COALESCE(tema, '') AS tema, COALESCE(gravedad, '') AS gravedad),
    sumadas AS (
      INSERT INTO analisis_total_dia AS t (cliente_id, dia, estado, postura, tema, gravedad, cantidad)
      SELECT cliente_id, dia, estado, postura, tema, gravedad, count(*) FROM idas
      GROUP BY cliente_id, dia, estado, postura, tema, gravedad
      ON CONFLICT (cliente_id, dia, estado, postura, tema, gravedad) DO UPDATE SET cantidad = t.cantidad + excluded.cantidad)
    SELECT count(*)::int AS pasadas FROM idas`;
  return fila?.pasadas ?? 0;
}
