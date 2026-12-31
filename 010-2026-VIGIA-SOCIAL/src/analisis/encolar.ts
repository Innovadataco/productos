/**
 * Lo que entra a la cola de análisis y lo que sale con su publicación. Se encola por diferencia: lo guardado que
 * todavía no tiene fila. Todo toma el candado del cliente; sin cliente activo no hace nada.
 */
import type { Transaccion } from "@/db/con-cliente";
import { pedirCandado } from "./candado";

export interface Pasada {
  readonly ahora: Date;
  /** Cuántas filas como mucho. */
  readonly maximo: number;
}

/** Las que siguen vigentes, primero las nuevas; con `leidasHasta`, solo las leídas para entonces. Dice cuántas entraron. */
export async function encolar(
  tx: Transaccion,
  { ahora, maximo, leidasHasta }: Pasada & { readonly leidasHasta?: Date },
): Promise<number> {
  if (!(await pedirCandado(tx))) return 0;
  // `leida_en` es la hora de la base: sin límite no se compara con la del agente, que puede ir atrasada.
  const hasta = leidasHasta?.toISOString() ?? null;
  return tx.$executeRaw`
    INSERT INTO analisis_mencion (cliente_id, publicacion_id, creada_en, leida_en, vence_en)
    SELECT p.cliente_id, p.id, p.creada_en, p.leida_en, p.vence_en FROM publicacion p
    WHERE p.origen = 'mencion' AND p.vence_en > ${ahora.toISOString()}::text::timestamptz
      AND (${hasta}::text IS NULL OR p.leida_en <= ${hasta}::text::timestamptz)
      AND NOT EXISTS (SELECT 1 FROM analisis_mencion a WHERE a.cliente_id = p.cliente_id AND a.publicacion_id = p.id)
    ORDER BY p.creada_en DESC LIMIT ${maximo}::int
    ON CONFLICT DO NOTHING`;
}

/**
 * Las vencidas que nunca entraron, para que borrarlas no las deje sin contar. Van las `maximo` primeras por plazo **con
 * sus empates**: una página entera vence a la vez, y el borrado puede llevarse cualquiera de ellas.
 */
export async function encolarVencidas(tx: Transaccion, { ahora, maximo }: Pasada): Promise<number> {
  if (!(await pedirCandado(tx))) return 0;
  return tx.$executeRaw`
    INSERT INTO analisis_mencion (cliente_id, publicacion_id, creada_en, leida_en, vence_en)
    SELECT p.cliente_id, p.id, p.creada_en, p.leida_en, p.vence_en
    FROM (SELECT cliente_id, id, creada_en, leida_en, vence_en FROM publicacion
      WHERE origen = 'mencion' AND vence_en <= ${ahora.toISOString()}::text::timestamptz
      ORDER BY vence_en FETCH FIRST (${maximo}::int) ROWS WITH TIES) p
    WHERE NOT EXISTS (SELECT 1 FROM analisis_mencion a WHERE a.cliente_id = p.cliente_id AND a.publicacion_id = p.id)
    ON CONFLICT DO NOTHING`;
}

/**
 * Una publicación que ya no está y no había vencido se olvidó a pedido: su análisis se va con ella, sin contarse. La
 * que ya venció le toca a `vencer`.
 */
export async function quitarOlvidadas(tx: Transaccion, { ahora, maximo }: Pasada): Promise<number> {
  if (!(await pedirCandado(tx))) return 0;
  return tx.$executeRaw`
    DELETE FROM analisis_mencion WHERE id IN (SELECT a.id FROM analisis_mencion a
      WHERE a.publicacion_id IS NOT NULL AND a.vence_en > ${ahora.toISOString()}::text::timestamptz
        AND NOT EXISTS (SELECT 1 FROM publicacion p WHERE p.cliente_id = a.cliente_id AND p.id = a.publicacion_id)
      LIMIT ${maximo}::int)`;
}
