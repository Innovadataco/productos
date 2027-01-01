/** Siembra de menciones inventadas para «Ahora», escrita por el superusuario. La hora es de 2030: nada vence solo. */
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import type { Mencion } from "../../unit/ahora/apoyo-menciones";
import { AGUA, PUENTE } from "../../unit/ahora/apoyo";
import { altaDe, altaDePersona, CLASIFICADA, POR_REVISAR, SIN_TEXTO, SIN_VINCULO, type Campos } from "./analisis";
import { USUARIO } from "./gasto";

/** 15:21 en Bogotá. */
export const AHORA = new Date("2030-01-15T20:21:00.000Z");
export const hace = (minutos: number): Date => new Date(AHORA.getTime() - minutos * 60_000);
/** La de `altaDePersona`. */
export const CUENTA_X = "700";
export const ENTORNO = Object.freeze({ VIGIA_CICLO_X_DIA: "1" });

const SOBRE = '{"v":1,"kid":"v1","iv":"aXY=","tag":"dGFn","ct":"Y3Q="}';
const CAMPOS_POR_ESTADO: Readonly<Record<Mencion["estado"], Campos>> = {
  clasificada: CLASIFICADA, por_revisar: POR_REVISAR, sin_texto: SIN_TEXTO, pendiente: {},
};

export async function ponerJson(db: PrismaClient, cliente: string, clave: string, valor: unknown): Promise<void> {
  await db.$executeRaw`
    INSERT INTO parametro (cliente_id, clave, valor, version, autor_id, motivo)
    VALUES (${cliente}::text::uuid, ${clave}, ${JSON.stringify(valor)}::text::jsonb, 1, ${USUARIO}::text::uuid, 'prueba')`;
}

export async function ponerFuente(
  db: PrismaClient, cliente: string, marcaEn: Date | null, posibleHueco = false, dudosoHasta: Date | null = null,
): Promise<void> {
  await db.$executeRaw`
    INSERT INTO lectura_fuente (cliente_id, fuente, marca, marca_en, vueltas, descartadas, posible_hueco, dudoso_hasta,
      historia_parcial)
    VALUES (${cliente}::text::uuid, 'menciones', NULL, ${marcaEn?.toISOString() ?? null}::text::timestamptz, 0, 0,
      ${posibleHueco}::boolean, ${dudosoHasta?.toISOString() ?? null}::text::timestamptz, false)`;
}

const AUTORIZACION_X = "00000000-0000-4000-8000-0000000000a1";
const CON_PERMISO = `'${SOBRE}'::jsonb, 1, ARRAY['tweet.read','users.read','offline.access'], now() + interval '1 hour', now()`;

/** Una lectura de menciones en curso, con esas ya recibidas. */
export const ponerRecorrido = (db: PrismaClient, cliente: string, iniciadoEn: Date, recibidas: number) => db.$executeRaw`
  UPDATE lectura_fuente SET iniciado_en = ${iniciadoEn.toISOString()}::text::timestamptz, recibidas = ${recibidas}::int,
    por_pagina = 50, desde_fecha = ${iniciadoEn.toISOString()}::text::timestamptz, cursor = 'cursor-inventado'
  WHERE cliente_id = ${cliente}::text::uuid AND fuente = 'menciones'`;

/** La autorización confirmada de esa cuenta, en lugar de la que hubiera. Sin los pasos: los disparadores no corren. */
export async function conectarX(
  db: PrismaClient, cliente: string, xId = CUENTA_X, esDuena = true, cuentaFija = xId, id = AUTORIZACION_X,
): Promise<void> {
  await db.$transaction([
    db.$executeRawUnsafe("SET LOCAL session_replication_role = replica"),
    db.$executeRaw`DELETE FROM x_autorizacion WHERE cliente_id = ${cliente}::text::uuid`,
    db.$executeRaw`DELETE FROM x_cuenta WHERE cliente_id = ${cliente}::text::uuid`,
    db.$executeRaw`INSERT INTO x_cuenta (cliente_id, cuenta_x_id, es_duena, duena_marcada_en)
      VALUES (${cliente}::text::uuid, ${cuentaFija}, ${esDuena}::boolean, CASE WHEN ${esDuena}::boolean THEN now() END)`,
    db.$executeRawUnsafe(`INSERT INTO x_autorizacion (id, cliente_id, iniciada_por, creada_en, orden, estado, confirmada_en,
        cuenta_x_id, cuenta_usuario, cuenta_nombre, permiso_sobre, llave_version, permisos, acceso_vence_en, acceso_emitido_en)
      VALUES ('${id}', '${cliente}', '${USUARIO}', now(), 1, 'vigente', now(),
        '${xId}', 'inventada', 'Inventada', ${CON_PERMISO})`),
  ]);
}

/** X conectada, temas, nombres, ciclo de cobro con su gasto previo y la última lectura hace un minuto. */
/** Con dos clientes a la vez, cada autorización lleva su id. */
export async function dejarListo(db: PrismaClient, cliente: string, autorizacion = AUTORIZACION_X): Promise<void> {
  await conectarX(db, cliente, CUENTA_X, true, CUENTA_X, autorizacion);
  await ponerJson(db, cliente, "temas", [AGUA, PUENTE]);
  await db.$executeRawUnsafe(altaDePersona(cliente, USUARIO));
  await db.$executeRaw`
    INSERT INTO gasto_ciclo (cliente_id, servicio, inicio, fin, previo_micro, tope_propio_micro)
    VALUES (${cliente}::text::uuid, 'x', '2030-01-01T00:00:00Z', '2030-02-01T00:00:00Z', 0, 12000000)`;
  await ponerFuente(db, cliente, hace(1));
}

let siguiente = 1;

async function sembrarPublicacion(db: PrismaClient, cliente: string, m: Pick<Mencion, "en" | "autor" | "guardada">): Promise<string> {
  const id = randomUUID();
  const creada = m.en.toISOString();
  await db.$executeRaw`
    INSERT INTO publicacion (id, cliente_id, x_id, origen, autor_x_id, tipo, creada_en, leida_en, vence_en, texto_sobre, llave_version)
    VALUES (${id}::text::uuid, ${cliente}::text::uuid, ${String(siguiente++)}, 'mencion', ${m.autor}, 'original',
      ${creada}::text::timestamptz, ${(m.guardada ?? m.en).toISOString()}::text::timestamptz, ${creada}::text::timestamptz + interval '72 hours',
      ${SOBRE}::text::jsonb, 1)`;
  return id;
}

/** `sinCola`: guardada, pero todavía sin entrar a la cola. */
export async function sembrarMencion(
  db: PrismaClient, cliente: string, m: Mencion & { readonly sinCola?: boolean }, otros: Campos = {},
): Promise<void> {
  const publicacion = await sembrarPublicacion(db, cliente, m);
  if (m.sinCola) return;
  const etiquetas: Campos = m.estado === "clasificada"
    ? { tema: m.tema, postura: m.enContra ? "en_contra" : "sin_postura", gravedad: m.alta ? "alta" : "media" }
    : {};
  await db.$executeRawUnsafe(altaDe(cliente, {
    ...CAMPOS_POR_ESTADO[m.estado], ...etiquetas, publicacion_id: publicacion, creada_en: m.en.toISOString(),
    leida_en: m.en.toISOString(), vence_en: new Date(m.en.getTime() + 72 * 3_600_000).toISOString(), ...otros,
  }));
}

/** Lo que queda de una ya borrada: la hora en punto y sus etiquetas. */
export async function sembrarCortada(db: PrismaClient, cliente: string, enPunto: Date, otros: Campos = {}): Promise<void> {
  const creada = enPunto.toISOString();
  await db.$executeRawUnsafe(altaDe(cliente, { ...CLASIFICADA, ...SIN_VINCULO, creada_en: creada, ...otros }));
}
