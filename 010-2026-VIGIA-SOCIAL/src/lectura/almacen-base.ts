/**
 * El almacén de lectura sobre PostgreSQL. Cada paso es una transacción corta, sin red, ya con su cliente fijado.
 * Todo lo que escribe toma el bloqueo del cliente y comprueba el turno. La hora entra de fuera, como en el gasto.
 */
import type { Transaccion } from "@/db/con-cliente";
import { crearRepositorioEstado } from "@/gasto/estado";
import { montoDe, type EnTransaccion } from "@/gasto/transaccion";
import { DURACION_TURNO_MS, ErrorTurnoPerdido, type Almacen, type Borradas } from "./almacen";
import { guardarEstadoDeRelectura, guardarFuente, insertarCifras, insertarPublicaciones } from "./base-escribir";
import { fuenteDe, propiaDe, relecturaDe, type Fila } from "./base-filas";

export interface DepsAlmacenBase {
  /** El mismo que fija `enTransaccion`. */
  readonly clienteId: string;
  readonly enTransaccion: EnTransaccion;
  readonly ahora: () => Date;
  readonly turnoMs?: number;
}

type Deps = Required<DepsAlmacenBase>;

/** El mismo que toman, en SQL, el borrado por id, el de todo lo leído y la baja. */
async function bloquear(tx: Transaccion): Promise<void> {
  await tx.$executeRaw`SELECT pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('vs010:lectura:' || vs010_cliente_actual()::text, 0))`;
}

const hasta = (d: Deps): string => new Date(d.ahora().getTime() + d.turnoMs).toISOString();

/** Renueva el turno o falla. La fila queda tomada: nadie se lo lleva hasta que esto confirme. */
async function exigirTurno(d: Deps, tx: Transaccion, turnoId: string): Promise<void> {
  await bloquear(tx);
  const filas = await tx.$executeRaw`
    UPDATE lectura_cliente SET turno_vence_en = ${hasta(d)}::text::timestamptz WHERE turno_id = ${turnoId}::text::uuid`;
  if (filas !== 1) throw new ErrorTurnoPerdido();
}

const conTurno = <T>(d: Deps, turnoId: string, fn: (tx: Transaccion) => Promise<T>) =>
  d.enTransaccion(async (tx) => {
    await exigirTurno(d, tx, turnoId);
    return fn(tx);
  });

const tomarTurno = (d: Deps) => (turnoId: string) =>
  d.enTransaccion(async (tx) => {
    await bloquear(tx);
    await tx.$executeRaw`INSERT INTO lectura_cliente (cliente_id) VALUES (vs010_cliente_actual())
      ON CONFLICT (cliente_id) DO NOTHING`;
    const filas = await tx.$executeRaw`
      UPDATE lectura_cliente SET turno_id = ${turnoId}::text::uuid, turno_vence_en = ${hasta(d)}::text::timestamptz
      WHERE turno_vence_en IS NULL OR turno_vence_en <= ${d.ahora().toISOString()}::text::timestamptz`;
    return filas === 1;
  });

const soltarTurno = (d: Deps) => (turnoId: string) =>
  d.enTransaccion(async (tx) => {
    await tx.$executeRaw`UPDATE lectura_cliente SET turno_id = NULL, turno_vence_en = NULL
      WHERE turno_id = ${turnoId}::text::uuid`;
  });

/** Sin turno ni bloqueo del cliente: lo que otro tenga tomado queda para el lote siguiente. */
async function borrarLote(tx: Transaccion, ahora: string, maximo: number): Promise<Borradas> {
  const menciones = await tx.$executeRaw`
    WITH v AS MATERIALIZED (SELECT id FROM publicacion
      WHERE origen = 'mencion' AND vence_en <= ${ahora}::text::timestamptz
      ORDER BY vence_en LIMIT ${maximo}::int FOR UPDATE SKIP LOCKED)
    DELETE FROM publicacion p USING v WHERE p.id = v.id`;
  const terceros = await tx.$executeRaw`
    WITH v AS MATERIALIZED (SELECT publicacion_id FROM publicacion_tercero
      WHERE vence_en <= ${ahora}::text::timestamptz ORDER BY vence_en LIMIT ${maximo}::int FOR UPDATE SKIP LOCKED)
    DELETE FROM publicacion_tercero t USING v WHERE t.publicacion_id = v.publicacion_id`;
  const huellas = await tx.$executeRaw`
    WITH v AS MATERIALIZED (SELECT huella FROM publicacion_huella
      WHERE vence_en <= ${ahora}::text::timestamptz ORDER BY vence_en LIMIT ${maximo}::int FOR UPDATE SKIP LOCKED)
    DELETE FROM publicacion_huella h USING v WHERE h.huella = v.huella`;
  return { menciones, terceros, huellas };
}

const lecturas = (d: Deps): Pick<Almacen, "leerEstado" | "consultar" | "leerRelectura" | "propiasDesde"> => ({
  leerEstado: (fuente) =>
    d.enTransaccion(async (tx) => {
      const [fila] = await tx.$queryRaw<Fila[]>`
        SELECT marca, marca_en, desde_id, desde_fecha, por_pagina, cursor, candidata, recibidas, iniciado_en,
          vueltas, descartadas, apartadas, posible_hueco, dudoso_hasta, historia_parcial
        FROM lectura_fuente WHERE fuente = ${fuente}`;
      return fuenteDe(fuente, fila);
    }),
  consultar: (claves) =>
    d.enTransaccion(async (tx) => {
      const presentes = await tx.$queryRaw<Array<{ x_id: string }>>`
        SELECT x_id FROM publicacion WHERE x_id = ANY(${claves.map((c) => c.xId)}::text[])`;
      const vigentes = await tx.$queryRaw<Array<{ huella: string }>>`
        SELECT encode(huella, 'hex') AS huella FROM publicacion_huella
        WHERE vence_en > ${d.ahora().toISOString()}::text::timestamptz
          AND huella = ANY(ARRAY(SELECT decode(h, 'hex') FROM unnest(${claves.map((c) => c.huella.toString("hex"))}::text[]) AS h))`;
      const conocidas = new Set(vigentes.map((f) => f.huella));
      return {
        presentes: new Set(presentes.map((f) => f.x_id)),
        conHuella: new Set(claves.filter((c) => conocidas.has(c.huella.toString("hex"))).map((c) => c.xId)),
      };
    }),
  leerRelectura: () =>
    d.enTransaccion(async (tx) => {
      const [fila] = await tx.$queryRaw<Fila[]>`
        SELECT relectura_hora_hasta, relectura_hora_no_antes_de, to_char(hora_dia, 'YYYY-MM-DD') AS hora_dia,
          hora_acierto_en, to_char(hora_sin_acierto_desde, 'YYYY-MM-DD') AS hora_sin_acierto_desde,
          to_char(relectura_dia, 'YYYY-MM-DD') AS relectura_dia, dia_acierto_en,
          to_char(dia_sin_acierto_desde, 'YYYY-MM-DD') AS dia_sin_acierto_desde,
          to_char(seguidores_dia, 'YYYY-MM-DD') AS seguidores_dia, seguidores_acierto_en,
          to_char(seguidores_sin_acierto_desde, 'YYYY-MM-DD') AS seguidores_sin_acierto_desde,
          propio_fallas, propio_hasta, propio_motivo, propio_sin_leer_desde, extras_no_antes_de
        FROM lectura_cliente`;
      return relecturaDe(fila);
    }),
  propiasDesde: (desde) =>
    d.enTransaccion(async (tx) => {
      const filas = await tx.$queryRaw<Fila[]>`
        SELECT p.creada_en, (SELECT max(c.leida_en) FROM publicacion_cifras c WHERE c.publicacion_id = p.id) AS cifra_en
        FROM publicacion p WHERE p.origen = 'propia' AND p.creada_en >= ${desde.toISOString()}::text::timestamptz
        ORDER BY p.creada_en, p.id`;
      return filas.map(propiaDe);
    }),
});

const escrituras = (d: Deps): Pick<Almacen, "guardarPagina" | "guardarRelectura" | "estadoDeCiclo"> => ({
  estadoDeCiclo: (turnoId) => {
    const { leer } = crearRepositorioEstado(d.enTransaccion);
    const { guardar } = crearRepositorioEstado((fn) => conTurno(d, turnoId, fn));
    return Object.freeze({ leer, guardar });
  },
  guardarPagina: (turnoId, lote) =>
    conTurno(d, turnoId, async (tx) => {
      await insertarPublicaciones(tx, lote.nuevas, d.ahora());
      await insertarCifras(tx, lote.cifras, d.ahora());
      await guardarFuente(tx, lote.estado, d.ahora());
    }),
  guardarRelectura: (turnoId, lote) =>
    conTurno(d, turnoId, async (tx) => {
      await insertarCifras(tx, lote.cifras ?? [], d.ahora());
      const s = lote.seguidores;
      if (s) {
        await tx.$executeRaw`INSERT INTO cuenta_seguidores (cliente_id, dia, seguidores, leida_en)
          VALUES (vs010_cliente_actual(), ${s.dia}::text::date, ${s.seguidores}::bigint,
            ${s.leidaEn.toISOString()}::text::timestamptz)
          ON CONFLICT (cliente_id, dia) DO NOTHING`;
      }
      await guardarEstadoDeRelectura(tx, lote);
    }),
});

export function crearAlmacenBase(deps: DepsAlmacenBase): Almacen {
  const d: Deps = { turnoMs: DURACION_TURNO_MS, ...deps };
  return Object.freeze({
    clienteId: d.clienteId,
    turnoMs: d.turnoMs,
    tomarTurno: tomarTurno(d),
    soltarTurno: soltarTurno(d),
    borrarVencido: (maximo: number) =>
      d.enTransaccion(async (tx) => {
        const b = await borrarLote(tx, d.ahora().toISOString(), maximo);
        return { menciones: montoDe(b.menciones), terceros: montoDe(b.terceros), huellas: montoDe(b.huellas) };
      }),
    ...lecturas(d),
    ...escrituras(d),
  });
}
