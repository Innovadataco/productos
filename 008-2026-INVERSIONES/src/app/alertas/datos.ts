/**
 * Qué lee /alertas: las alertas de los últimos 30 días (con la especie y las fechas del decreto) y la marca de vista de cada
 * una, y el contador del menú (las de los últimos 7 días sin marcar). Solo lectura, con `select` explícito. `hoy` es el día de
 * Colombia (medianoche UTC): las alertas de días posteriores no se muestran.
 */
import "server-only";
import { Prisma, type PrismaClient } from "@prisma/client";
import { sumarDias } from "@/plan/fechas";
import { diaIso } from "@/precios/horario";
import { TOPE_ALERTAS, VENTANA_ALERTAS_DIAS, VENTANA_CONTADOR_DIAS } from "./parametros";
import { construirVista, type FilaAlerta, type VistaAlertas } from "./vista";

type Lector = Pick<PrismaClient, "alerta" | "$queryRaw">;

interface FilaSuperada {
  readonly alertaId: string;
  readonly instante: Date;
}

const desdeDe = (hoy: Date, dias: number): Date => sumarDias(hoy, -(dias - 1));

/**
 * Por cada alerta DATO_VIEJO de la rueda de la ventana, el primer dato de su especie que llegó DESPUÉS de detectarla
 * (`traidoEn` > `detectadaEn`) y es más nuevo que el suyo (`instante` > `instanteDato`, o la apertura de las 9:30 si la fila no
 * lo trae), dentro del día de Colombia de la alerta. Mira barras (`precio_intradia`) y la meta (`precio_negocio`); no cuenta las
 * correcciones. Solo SELECT, parametrizado con Prisma.sql; no escribe nada. El día de Colombia es `dia` + 5 h en UTC.
 */
export function consultaSuperadas(desde: Date, hoy: Date): Prisma.Sql {
  return Prisma.sql`
    SELECT a."id" AS "alertaId", s."instante" AS "instante"
    FROM (
      SELECT "id", "instrumentoId", "detectadaEn", "instanteDato",
             ("dia"::timestamp + interval '5 hours') AT TIME ZONE 'UTC' AS "inicio"
      FROM "alerta"
      WHERE "tipo" = 'DATO_VIEJO' AND "sentido" = 'RUEDA' AND "dia" >= ${diaIso(desde)}::date AND "dia" <= ${diaIso(hoy)}::date
    ) a
    CROSS JOIN LATERAL (
      SELECT d."instante"
      FROM (
        SELECT "instante", "traidoEn" FROM "precio_intradia" WHERE "instrumentoId" = a."instrumentoId"
        UNION ALL
        SELECT "instante", "traidoEn" FROM "precio_negocio" WHERE "instrumentoId" = a."instrumentoId"
      ) d
      WHERE d."traidoEn" > a."detectadaEn"
        AND d."instante" > COALESCE(a."instanteDato", a."inicio" + interval '9 hours 30 minutes')
        AND d."instante" >= a."inicio" AND d."instante" < a."inicio" + interval '24 hours'
      ORDER BY d."traidoEn" ASC, d."instante" ASC
      LIMIT 1
    ) s`;
}

async function superadas(db: Lector, desde: Date, hoy: Date): Promise<ReadonlyMap<string, Date>> {
  const filas = await db.$queryRaw<FilaSuperada[]>(consultaSuperadas(desde, hoy));
  return new Map(filas.map((f) => [f.alertaId, f.instante]));
}

export async function datosDeAlertas(db: Lector, hoy: Date): Promise<VistaAlertas> {
  const desde = desdeDe(hoy, VENTANA_ALERTAS_DIAS);
  const filas = await db.alerta.findMany({
    where: { dia: { gte: desde, lte: hoy } },
    select: {
      id: true, dia: true, tipo: true, sentido: true, base: true, precio: true, referencia: true, variacionPct: true, umbral: true, instanteDato: true,
      traidoEn: true, fuente: true, conRetraso: true, minutosDeEdad: true, esFechaEx: true, detectadaEn: true,
      instrumento: { select: { nemotecnico: true } },
      decreto: { select: { fechaEx: true, fechaPago: true } },
      vista: { select: { vistaEn: true } },
    },
    orderBy: [{ dia: "desc" }, { detectadaEn: "desc" }, { id: "asc" }],
    take: TOPE_ALERTAS,
  });
  const superadaCon = await superadas(db, desde, hoy);
  const lista: FilaAlerta[] = filas.map(({ instrumento, decreto, vista, ...f }) => ({
    ...f,
    nemotecnico: instrumento?.nemotecnico ?? null,
    fechaExDecreto: decreto?.fechaEx ?? null,
    fechaPagoDecreto: decreto?.fechaPago ?? null,
    vistaEn: vista?.vistaEn ?? null,
    superadaCon: superadaCon.get(f.id) ?? null,
  }));
  return construirVista(lista);
}

/** Las alertas de los últimos 7 días (hoy y los 6 anteriores) que nadie marcó como vistas. */
export async function contarPendientes(db: Lector, hoy: Date): Promise<number> {
  return db.alerta.count({ where: { dia: { gte: desdeDe(hoy, VENTANA_CONTADOR_DIAS), lte: hoy }, vista: { is: null } } });
}
