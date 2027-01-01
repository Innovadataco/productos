/**
 * Los conteos de «Ahora», en una sola sentencia: entre dos, un barrido los descuadraría. De aquí no sale ningún id,
 * cuenta ni texto. El cliente es el de la transacción (políticas de fila) y las reglas están en `resumen.ts`.
 *
 * Lo vencido se filtra aquí, en `visible_p` y `visible_a`: la web ya no lo ve por su política, pero el agente sí, y el
 * aviso tiene que contar lo mismo que la pantalla. Ninguna otra parte lee esas dos tablas directamente.
 */
import type { Transaccion } from "@/db/con-cliente";
import { TEMA_OTRO } from "@/clasificador/etiquetas";
import { GRAVES_RECIENTES, type Conteos } from "./resumen";

/** Un rato de tiempo, [desde, hasta). */
export interface Periodo {
  readonly desde: Date;
  /** La hora en punto en que cae `desde`: lo ya cortado solo conserva esa hora y podría ser de este periodo. */
  readonly desdeHora: Date;
  readonly hasta: Date;
  /** De cuáles se quiere el detalle por tema. */
  readonly conTemas: boolean;
}

export interface ConteoDePeriodo extends Conteos {
  /** Su puesto en lo pedido. */
  readonly periodo: number;
  readonly autoresEnContra: number;
  readonly autoresEnContraOPendientes: number;
  /** Las que contarían en la unión y ya no tienen publicación: con una basta para no saber cuántas cuentas son. */
  readonly sinCuenta: number;
}

export interface ConteoDeTema {
  readonly periodo: number;
  readonly tema: string;
  readonly enContra: number;
  readonly alta: number;
  readonly autores: number;
  readonly sinCuenta: number;
}

export interface Conteo {
  /** Uno por periodo, en su orden. */
  readonly periodos: readonly ConteoDePeriodo[];
  readonly temas: readonly ConteoDeTema[];
  readonly graves: { readonly total: number; readonly deAyer: number };
  readonly gravesRecientes: readonly { readonly en: number; readonly tema: string }[];
  /** Milisegundos: cuándo se guardó por última vez alguna de las creadas desde `trasLectura`. */
  readonly guardadaEn: number | null;
  readonly pendientes: {
    readonly sinAnalizar: number;
    /** Milisegundos. */
    readonly masViejaEn: number | null;
    readonly porRevisar: number;
    readonly vencidas: number;
    readonly modeloNoResponde: boolean;
  };
}

export interface QueContar {
  readonly ahora: Date;
  readonly periodos: readonly Periodo[];
  readonly temas: readonly string[];
  /** Desde cuándo una mención es posterior a la última lectura terminada; `null` si no hay ninguna. */
  readonly trasLectura: Date | null;
  readonly medianoche: Date;
  /** Desde cuándo se nombran las de gravedad alta: la medianoche o el inicio de la ventana, lo que sea antes. */
  readonly gravesDesde: Date;
}

const NADA: Omit<ConteoDePeriodo, "periodo"> = Object.freeze({
  menciones: 0, analizadas: 0, enContra: 0, sinAnalizar: 0, porRevisar: 0,
  autoresEnContra: 0, autoresEnContraOPendientes: 0, sinCuenta: 0,
});

const texto = (en: Date): string => en.toISOString();

export async function contar(tx: Transaccion, q: QueContar): Promise<Conteo> {
  const periodos = JSON.stringify(
    q.periodos.map((p, k) => ({ k, desde: p.desde, desde_hora: p.desdeHora, hasta: p.hasta, con_temas: p.conTemas })),
  );
  const primero = new Date(Math.min(q.gravesDesde.getTime(), ...q.periodos.map((p) => p.desdeHora.getTime())));
  const ultimo = new Date(q.ahora.getTime() + 1);
  const [fila] = await tx.$queryRaw<Conteo[]>`
    WITH visible_p AS NOT MATERIALIZED (
      -- Sin materializar: cada lectura sigue usando los índices de la tabla.
      SELECT id, origen, autor_x_id, creada_en, leida_en FROM publicacion WHERE vence_en IS NULL OR vence_en > now()
    ), visible_a AS NOT MATERIALIZED (
      SELECT publicacion_id, creada_en, estado, motivo, ultimo_intento_en, postura, tema, gravedad, cerrada_en
      FROM analisis_mencion WHERE vence_en IS NULL OR vence_en > now()
    ), periodo AS MATERIALIZED (
      SELECT * FROM jsonb_to_recordset(${periodos}::text::jsonb)
        AS p(k int, desde timestamptz, desde_hora timestamptz, hasta timestamptz, con_temas boolean)
    ), sin_cola AS MATERIALIZED (
      -- Guardadas que aún no entran a la cola: también faltan por analizar.
      SELECT p.creada_en, p.autor_x_id FROM visible_p p
      WHERE p.origen = 'mencion' AND NOT EXISTS (SELECT 1 FROM visible_a a WHERE a.publicacion_id = p.id)
    ), fila AS MATERIALIZED (
      SELECT a.creada_en, a.estado, a.gravedad, p.autor_x_id AS autor,
        a.estado = 'clasificada' AND a.postura = 'en_contra' AS critica,
        CASE WHEN a.tema = ANY(${[...q.temas]}::text[]) THEN a.tema ELSE ${TEMA_OTRO}::text END AS tema
      FROM visible_a a LEFT JOIN visible_p p ON p.id = a.publicacion_id
      WHERE a.creada_en >= ${texto(primero)}::text::timestamptz AND a.creada_en < ${texto(ultimo)}::text::timestamptz
      UNION ALL
      SELECT s.creada_en, 'pendiente', NULL, s.autor_x_id, false, NULL FROM sin_cola s
      WHERE s.creada_en >= ${texto(primero)}::text::timestamptz AND s.creada_en < ${texto(ultimo)}::text::timestamptz
    ), en_periodo AS MATERIALIZED (
      SELECT p.k, p.con_temas, f.*, f.creada_en >= p.desde AS dentro, f.critica OR f.estado <> 'clasificada' AS podria
      FROM periodo p JOIN fila f ON f.creada_en < p.hasta
        AND f.creada_en >= CASE WHEN f.autor IS NULL THEN p.desde_hora ELSE p.desde END
    ), falta AS MATERIALIZED (
      SELECT creada_en, motivo, ultimo_intento_en FROM visible_a WHERE estado = 'pendiente'
      UNION ALL SELECT creada_en, NULL, NULL FROM sin_cola
    ), grave AS MATERIALIZED (
      SELECT creada_en, tema, autor FROM fila
      WHERE estado = 'clasificada' AND gravedad = 'alta' AND creada_en >= ${texto(q.gravesDesde)}::text::timestamptz
    )
    SELECT
      (SELECT coalesce(jsonb_agg(x), '[]') FROM (
        SELECT k AS periodo, count(*) FILTER (WHERE dentro) AS menciones,
          count(*) FILTER (WHERE dentro AND estado = 'clasificada') AS analizadas,
          count(*) FILTER (WHERE dentro AND critica) AS "enContra",
          count(*) FILTER (WHERE dentro AND estado = 'pendiente') AS "sinAnalizar",
          count(*) FILTER (WHERE dentro AND estado = 'por_revisar') AS "porRevisar",
          count(DISTINCT autor) FILTER (WHERE critica) AS "autoresEnContra",
          count(DISTINCT autor) FILTER (WHERE podria) AS "autoresEnContraOPendientes",
          count(*) FILTER (WHERE podria AND autor IS NULL) AS "sinCuenta"
        FROM en_periodo GROUP BY k) x) AS periodos,
      (SELECT coalesce(jsonb_agg(x), '[]') FROM (
        SELECT k AS periodo, tema, count(*) FILTER (WHERE dentro) AS "enContra",
          count(*) FILTER (WHERE dentro AND gravedad = 'alta') AS alta,
          count(DISTINCT autor) AS autores, count(*) FILTER (WHERE autor IS NULL) AS "sinCuenta"
        FROM en_periodo WHERE con_temas AND critica GROUP BY k, tema) x) AS temas,
      (SELECT jsonb_build_object('total', count(*),
        'deAyer', count(*) FILTER (WHERE creada_en < ${texto(q.medianoche)}::text::timestamptz)) FROM grave) AS graves,
      (SELECT coalesce(jsonb_agg(x), '[]') FROM (
        -- Las tres más nuevas y, de esas, las que conservan los minutos: las cortadas pudieron ser del final de su hora.
        SELECT floor(extract(epoch FROM creada_en) * 1000)::bigint AS en, tema FROM (
          SELECT * FROM grave ORDER BY CASE WHEN autor IS NULL THEN creada_en + interval '1 hour' ELSE creada_en END DESC, tema
          LIMIT ${GRAVES_RECIENTES}::int) g
        WHERE autor IS NOT NULL ORDER BY creada_en DESC, tema) x) AS "gravesRecientes",
      (SELECT floor(extract(epoch FROM max(leida_en)) * 1000)::float8 FROM visible_p
        WHERE origen = 'mencion' AND creada_en >= ${q.trasLectura && texto(q.trasLectura)}::text::timestamptz
          AND creada_en < ${texto(ultimo)}::text::timestamptz) AS "guardadaEn",
      jsonb_build_object(
        'sinAnalizar', (SELECT count(*) FROM falta),
        'masViejaEn', (SELECT floor(extract(epoch FROM min(creada_en)) * 1000)::bigint FROM falta),
        'porRevisar', (SELECT count(*) FROM visible_a WHERE estado = 'por_revisar' AND publicacion_id IS NOT NULL),
        'vencidas', (SELECT count(*) FROM visible_a WHERE estado = 'vencida'
          -- Las cortadas solo conservan la hora en punto en que se cerraron: con una hora más no se escapa ninguna.
          AND cerrada_en > ${texto(q.ahora)}::text::timestamptz - interval '25 hours'),
        -- Ya se recuperó si clasificó algo después de la última vez que no respondió.
        'modeloNoResponde', (SELECT coalesce(max(f.ultimo_intento_en) > coalesce((SELECT max(a.cerrada_en)
            FROM visible_a a WHERE a.estado = 'clasificada' AND a.publicacion_id IS NOT NULL), '-infinity'), false)
          FROM falta f WHERE f.motivo = 'modelo_no_responde')) AS pendientes`;
  if (!fila) throw new Error("La consulta de «Ahora» no devolvió su fila.");
  const porPeriodo = new Map(fila.periodos.map((p) => [p.periodo, p]));
  return { ...fila, periodos: q.periodos.map((_, k) => porPeriodo.get(k) ?? { ...NADA, periodo: k }) };
}
