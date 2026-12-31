/**
 * Lo que escribe el almacén de la base, dentro de una transacción que ya comprobó el turno. Las filas viajan como
 * un JSON por sentencia: una página entera tiene que caber en el plazo de la transacción.
 */
import type { Transaccion } from "@/db/con-cliente";
import type { CifrasLeidas, LoteRelectura, PublicacionNueva } from "./almacen";
import type { EstadoFuente } from "./tipos";

const iso = (fecha: Date | null | undefined): string | null => fecha?.toISOString() ?? null;

const filaDe = ({ fila: f, huella }: PublicacionNueva) => ({
  id: f.id,
  x_id: f.xId,
  origen: f.origen,
  autor_x_id: f.autorXId,
  tipo: f.tipo,
  conversacion_x_id: f.conversacionXId,
  responde_a_x_id: f.respondeAXId,
  creada_en: iso(f.creadaEn),
  vence_en: iso(f.venceEn),
  texto_sobre: f.textoSobre,
  llave_version: f.llaveVersion,
  huella: huella.toString("hex"),
});

/** Los uuid de las que entraron: ni las que ya están ni las que tienen huella vigente. */
async function insertarFilas(tx: Transaccion, nuevas: readonly PublicacionNueva[], ahora: Date): Promise<Set<string>> {
  const json = JSON.stringify(nuevas.map(filaDe));
  const entraron = await tx.$queryRaw<Array<{ id: string }>>`
    INSERT INTO publicacion (id, cliente_id, x_id, origen, autor_x_id, tipo, conversacion_x_id, responde_a_x_id,
      creada_en, vence_en, texto_sobre, llave_version)
    SELECT n.id, vs010_cliente_actual(), n.x_id, n.origen, n.autor_x_id, n.tipo, n.conversacion_x_id,
      n.responde_a_x_id, n.creada_en, n.vence_en, NULLIF(n.texto_sobre, 'null'::jsonb), n.llave_version
    FROM jsonb_to_recordset(${json}::text::jsonb) AS n(id uuid, x_id text, origen text, autor_x_id text, tipo text,
      conversacion_x_id text, responde_a_x_id text, creada_en timestamptz, vence_en timestamptz, texto_sobre jsonb,
      llave_version int, huella text)
    WHERE NOT EXISTS (SELECT 1 FROM publicacion_huella h
      WHERE h.huella = decode(n.huella, 'hex') AND h.vence_en > ${ahora.toISOString()}::text::timestamptz)
    ON CONFLICT (cliente_id, x_id) DO NOTHING
    RETURNING id`;
  return new Set(entraron.map((f) => f.id));
}

async function insertarTerceros(tx: Transaccion, entraron: readonly PublicacionNueva[]): Promise<void> {
  const filas = entraron.flatMap(({ fila, terceros: t }) =>
    t ? [{ id: fila.id, responde_a: t.respondeAXId, conversacion: t.conversacionXId, vence_en: iso(t.venceEn) }] : [],
  );
  if (filas.length === 0) return;
  await tx.$executeRaw`
    INSERT INTO publicacion_tercero (cliente_id, publicacion_id, responde_a_x_id, conversacion_x_id, vence_en)
    SELECT vs010_cliente_actual(), t.id, t.responde_a, t.conversacion, t.vence_en
    FROM jsonb_to_recordset(${JSON.stringify(filas)}::text::jsonb)
      AS t(id uuid, responde_a text, conversacion text, vence_en timestamptz)`;
}

/** El agente no puede cambiar una huella: la vencida se borra y se vuelve a poner. */
async function insertarHuellas(tx: Transaccion, entraron: readonly PublicacionNueva[], ahora: Date): Promise<void> {
  const filas = entraron.flatMap(({ huella, huellaVenceEn }) =>
    huellaVenceEn ? [{ huella: huella.toString("hex"), vence_en: iso(huellaVenceEn) }] : [],
  );
  if (filas.length === 0) return;
  const json = JSON.stringify(filas);
  await tx.$executeRaw`
    DELETE FROM publicacion_huella WHERE vence_en <= ${ahora.toISOString()}::text::timestamptz
      AND huella IN (SELECT decode(h.huella, 'hex') FROM jsonb_to_recordset(${json}::text::jsonb) AS h(huella text))`;
  await tx.$executeRaw`
    INSERT INTO publicacion_huella (cliente_id, huella, motivo, vence_en)
    SELECT vs010_cliente_actual(), decode(h.huella, 'hex'), 'leida', h.vence_en
    FROM jsonb_to_recordset(${json}::text::jsonb) AS h(huella text, vence_en timestamptz)
    ON CONFLICT (cliente_id, huella) DO NOTHING`;
}

export async function insertarPublicaciones(tx: Transaccion, nuevas: readonly PublicacionNueva[], ahora: Date) {
  if (nuevas.length === 0) return;
  const ids = await insertarFilas(tx, nuevas, ahora);
  const entraron = nuevas.filter((n) => ids.has(n.fila.id));
  await insertarTerceros(tx, entraron);
  await insertarHuellas(tx, entraron, ahora);
}

/** Solo de lo que está guardado. Lo ya vencido se salta: el borrado puede estar llevándoselo sin turno. */
export async function insertarCifras(tx: Transaccion, cifras: readonly CifrasLeidas[], ahora: Date): Promise<void> {
  if (cifras.length === 0) return;
  const filas = cifras.map(({ xId, leidaEn, cifras: c }) => ({
    x_id: xId,
    leida_en: iso(leidaEn),
    vistas: c.vistas,
    me_gusta: c.meGusta,
    reposts: c.reposts,
    citas: c.citas,
    respuestas: c.respuestas,
  }));
  await tx.$executeRaw`
    INSERT INTO publicacion_cifras (cliente_id, publicacion_id, leida_en, vistas, me_gusta, reposts, citas, respuestas)
    SELECT p.cliente_id, p.id, c.leida_en, c.vistas, c.me_gusta, c.reposts, c.citas, c.respuestas
    FROM jsonb_to_recordset(${JSON.stringify(filas)}::text::jsonb) AS c(x_id text, leida_en timestamptz,
      vistas bigint, me_gusta bigint, reposts bigint, citas bigint, respuestas bigint)
    JOIN publicacion p ON p.x_id = c.x_id
    WHERE p.vence_en IS NULL OR p.vence_en > ${ahora.toISOString()}::text::timestamptz`;
}

/** `posible_hueco_en` e `historia_parcial_en` dicen desde cuándo: los avisos no se apagan solos. */
export async function guardarFuente(tx: Transaccion, e: EstadoFuente, ahora: Date): Promise<void> {
  const r = e.recorrido;
  const en = ahora.toISOString();
  await tx.$executeRaw`
    INSERT INTO lectura_fuente (cliente_id, fuente, marca, marca_en, desde_id, desde_fecha, por_pagina, cursor,
      candidata, recibidas, iniciado_en, vueltas, descartadas, apartadas, posible_hueco, posible_hueco_en, dudoso_hasta,
      historia_parcial, historia_parcial_en)
    VALUES (vs010_cliente_actual(), ${e.fuente}, ${e.marca}::text, ${iso(e.marcaEn)}::text::timestamptz,
      ${r?.desde.tipo === "id" ? r.desde.id : null}::text,
      ${r?.desde.tipo === "fecha" ? iso(r.desde.fecha) : null}::text::timestamptz, ${r?.porPagina ?? null}::int,
      ${r?.cursor ?? null}::text, ${r?.candidata ?? null}::text, ${r?.recibidas ?? null}::int,
      ${iso(r?.iniciadoEn)}::text::timestamptz, ${e.vueltas}::int, ${e.descartadas}::int, ${e.apartadas}::int, ${e.posibleHueco}::boolean,
      CASE WHEN ${e.posibleHueco}::boolean THEN ${en}::text::timestamptz END, ${iso(e.dudosoHasta)}::text::timestamptz,
      ${e.historiaParcial}::boolean,
      CASE WHEN ${e.historiaParcial}::boolean THEN ${en}::text::timestamptz END)
    ON CONFLICT (cliente_id, fuente) DO UPDATE SET marca = excluded.marca, marca_en = excluded.marca_en,
      desde_id = excluded.desde_id, desde_fecha = excluded.desde_fecha, por_pagina = excluded.por_pagina,
      cursor = excluded.cursor, candidata = excluded.candidata, recibidas = excluded.recibidas,
      iniciado_en = excluded.iniciado_en, vueltas = excluded.vueltas, descartadas = excluded.descartadas, apartadas = excluded.apartadas,
      posible_hueco = excluded.posible_hueco, dudoso_hasta = excluded.dudoso_hasta, historia_parcial = excluded.historia_parcial,
      posible_hueco_en = CASE WHEN excluded.posible_hueco
        THEN coalesce(lectura_fuente.posible_hueco_en, excluded.posible_hueco_en) END,
      historia_parcial_en = CASE WHEN excluded.historia_parcial
        THEN coalesce(lectura_fuente.historia_parcial_en, excluded.historia_parcial_en) END`;
}

const COLUMNAS_DE_RELECTURA = {
  horaHasta: "relectura_hora_hasta",
  horaNoAntesDe: "relectura_hora_no_antes_de",
  horaDia: "hora_dia",
  horaAciertoEn: "hora_acierto_en",
  horaSinAciertoDesde: "hora_sin_acierto_desde",
  dia: "relectura_dia",
  diaAciertoEn: "dia_acierto_en",
  diaSinAciertoDesde: "dia_sin_acierto_desde",
  seguidoresDia: "seguidores_dia",
  seguidoresAciertoEn: "seguidores_acierto_en",
  seguidoresSinAciertoDesde: "seguidores_sin_acierto_desde",
  propioFallas: "propio_fallas",
  propioHasta: "propio_hasta",
  propioMotivo: "propio_motivo",
  propioSinLeerDesde: "propio_sin_leer_desde",
  extrasNoAntesDe: "extras_no_antes_de",
} as const satisfies Record<Exclude<keyof LoteRelectura, "cifras" | "seguidores">, string>;

/** Solo viajan las columnas que el lote trae; las demás se quedan como están. */
export async function guardarEstadoDeRelectura(tx: Transaccion, lote: LoteRelectura): Promise<void> {
  const cambios = Object.fromEntries(
    Object.entries(COLUMNAS_DE_RELECTURA).flatMap(([campo, columna]) => {
      const valor = lote[campo as keyof typeof COLUMNAS_DE_RELECTURA];
      return valor === undefined ? [] : [[columna, valor]];
    }),
  );
  const j = JSON.stringify(cambios);
  await tx.$executeRaw`
    UPDATE lectura_cliente SET (relectura_hora_hasta, relectura_hora_no_antes_de, hora_dia, hora_acierto_en,
      hora_sin_acierto_desde, relectura_dia, dia_acierto_en, dia_sin_acierto_desde, seguidores_dia,
      seguidores_acierto_en, seguidores_sin_acierto_desde, propio_fallas, propio_hasta, propio_motivo,
      propio_sin_leer_desde, extras_no_antes_de) =
    (SELECT n.relectura_hora_hasta, n.relectura_hora_no_antes_de, n.hora_dia, n.hora_acierto_en,
      n.hora_sin_acierto_desde, n.relectura_dia, n.dia_acierto_en, n.dia_sin_acierto_desde, n.seguidores_dia,
      n.seguidores_acierto_en, n.seguidores_sin_acierto_desde, n.propio_fallas, n.propio_hasta, n.propio_motivo,
      n.propio_sin_leer_desde, n.extras_no_antes_de
      FROM jsonb_populate_record(lectura_cliente, ${j}::text::jsonb) AS n)`;
}
