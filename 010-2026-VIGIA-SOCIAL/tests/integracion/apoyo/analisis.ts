/** Siembra de la cola de análisis, escrita por el superusuario: salta políticas y permisos, no las restricciones. */
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";

export const TABLAS_DE_ANALISIS = ["analisis_mencion", "analisis_total_dia", "persona_vigilada"] as const;

export type Campos = Readonly<Record<string, string | number | null>>;

/** Una pendiente recién leída. Las horas son de 2030 para no chocar con el reloj de la base. */
export const PENDIENTE: Campos = Object.freeze({
  creada_en: "2030-01-01T12:34:56.789Z",
  leida_en: "2030-01-01T12:40:11Z",
  vence_en: "2030-01-04T12:40:11Z",
});

export const CLASIFICADA: Campos = Object.freeze({
  ...PENDIENTE,
  estado: "clasificada",
  postura: "en_contra",
  tema: "el corte de agua",
  gravedad: "media",
  contexto: "propia",
  modelo: "modelo-inventado:1b",
  version_instrucciones: "v0",
  duracion_ms: 4_400,
  ultimo_intento_en: "2030-01-01T12:41:07Z",
  cerrada_en: "2030-01-01T12:41:12Z",
});

export const SIN_TEXTO: Campos = Object.freeze({ ...PENDIENTE, estado: "sin_texto", cerrada_en: "2030-01-01T12:41:12Z" });

export const POR_REVISAR: Campos = Object.freeze({
  ...PENDIENTE,
  estado: "por_revisar",
  motivo: "falla_con_este_texto",
  fallos_propios: 3,
  cerrada_en: "2030-01-01T12:41:12Z",
});

/** Lo que queda de una clasificada al cortar el vínculo. */
export const SIN_VINCULO: Campos = Object.freeze({
  publicacion_id: null,
  creada_en: "2030-01-01T12:00:00Z",
  leida_en: null,
  vence_en: null,
  ultimo_intento_en: null,
  contexto: null,
  duracion_ms: null,
  cerrada_en: "2030-01-01T12:00:00Z",
});

const literal = (v: string | number | null): string => {
  if (v === null) return "NULL";
  return typeof v === "number" ? String(v) : `'${v.replaceAll("'", "''")}'`;
};

/** La sentencia de alta, con una publicación propia salvo que se diga otra. */
export function altaDe(cliente: string, campos: Campos, id: string = randomUUID()): string {
  const fila: Campos = { id, cliente_id: cliente, publicacion_id: randomUUID(), ...campos };
  return `INSERT INTO analisis_mencion (${Object.keys(fila).join(", ")}) VALUES (${Object.values(fila).map(literal).join(", ")})`;
}

export async function sembrarAnalisis(db: PrismaClient, cliente: string, campos: Campos = PENDIENTE): Promise<string> {
  const id = randomUUID();
  await db.$executeRawUnsafe(altaDe(cliente, campos, id));
  return id;
}

/** La fila entera, con cada columna que tenga la tabla. */
export async function filaDeAnalisis(db: PrismaClient, id: string): Promise<Record<string, unknown> | null> {
  const [fila] = await db.$queryRawUnsafe<Array<{ fila: Record<string, unknown> }>>(
    `SELECT to_jsonb(a) AS fila FROM analisis_mencion a WHERE id = '${id}'`,
  );
  return fila?.fila ?? null;
}

export async function contarAnalisis(db: PrismaClient, cliente: string): Promise<Record<string, number>> {
  const cuentas = await Promise.all(
    TABLAS_DE_ANALISIS.map(async (tabla) => {
      const [f] = await db.$queryRawUnsafe<Array<{ n: number }>>(
        `SELECT count(*)::int AS n FROM ${tabla} WHERE cliente_id = '${cliente}'`,
      );
      return [tabla, f!.n] as const;
    }),
  );
  return Object.fromEntries(cuentas);
}

export const altaDeTotal = (cliente: string, cantidad = 1): string =>
  `INSERT INTO analisis_total_dia (cliente_id, dia, estado, postura, tema, gravedad, cantidad)
   VALUES ('${cliente}', '2029-09-01', 'sin_texto', '', '', '', ${cantidad})`;

export const altaDePersona = (cliente: string, autor: string): string =>
  `INSERT INTO persona_vigilada (id, cliente_id, cuenta_x_id, version, sobre, llave_version, autor_id)
   VALUES ('${randomUUID()}', '${cliente}', '700', 1, '{}', 1, '${autor}')`;

/** Alguien espera un bloqueo: así se sabe que el otro está detenido, no solo que tarda. */
export async function hayQuienEspera(db: PrismaClient): Promise<boolean> {
  const [f] = await db.$queryRaw<Array<{ n: number }>>`SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted`;
  return f!.n > 0;
}

export interface PublicacionSembrada {
  readonly xId: string;
  readonly origen?: "mencion" | "propia";
  readonly autor?: string;
  readonly creadaEn?: string;
  readonly leidaEn?: string;
  readonly venceEn?: string;
}

/** Una publicación sembrada con las horas de `PENDIENTE`. Devuelve su id. */
export async function sembrarPublicacion(db: PrismaClient, cliente: string, p: PublicacionSembrada): Promise<string> {
  const id = randomUUID();
  const mencion = p.origen !== "propia";
  const campos: Campos = {
    id, cliente_id: cliente, x_id: p.xId, origen: p.origen ?? "mencion", tipo: "original",
    autor_x_id: mencion ? (p.autor ?? "200") : null,
    creada_en: p.creadaEn ?? PENDIENTE.creada_en!, leida_en: p.leidaEn ?? PENDIENTE.leida_en!,
    vence_en: mencion ? (p.venceEn ?? PENDIENTE.vence_en!) : null,
    texto_sobre: '{"v":1,"kid":"v1","iv":"aXY=","tag":"dGFn","ct":"Y3Q="}', llave_version: 1,
  };
  await db.$executeRawUnsafe(
    `INSERT INTO publicacion (${Object.keys(campos).join(", ")}) VALUES (${Object.values(campos).map(literal).join(", ")})`,
  );
  return id;
}

/** Las filas de análisis de un cliente, por el id de su publicación (o «sin vínculo»). */
export async function estadosDeAnalisis(db: PrismaClient, cliente: string): Promise<Array<[string, string]>> {
  const filas = await db.$queryRawUnsafe<Array<{ publicacion: string; estado: string }>>(
    `SELECT COALESCE(publicacion_id::text, 'sin vínculo') AS publicacion, estado FROM analisis_mencion
     WHERE cliente_id = '${cliente}' ORDER BY creada_en, estado`,
  );
  return filas.map((f) => [f.publicacion, f.estado]);
}
