/** Menciones inventadas y recientes en la base del recorrido, para que «Ahora» las lea de verdad. */
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { altaDe, altaDePersona, CLASIFICADA } from "../../integracion/apoyo/analisis";
import type { Persona } from "./cuentas";
import { URL_DEL_DUENO } from "./entorno";

export const TEMA = "el corte de agua";
/** Alcanza para la alerta de omisión, que es de 10 cuentas distintas. */
const CUENTAS = 12;
/** Seguidas, para que casi nunca queden a los dos lados de la medianoche. */
const ENTRE_MENCIONES_MS = 2000;
const CONSERVACION_MS = 72 * 60 * 60_000;
const CUENTA_X = "700";
const SOBRE = '{"v":1,"kid":"v1","iv":"aXY=","tag":"dGFn","ct":"Y3Q="}';

/** X conectada, un tema, el ciclo de cobro y una lectura recién terminada con 12 cuentas en contra. */
export async function sembrarAhora({ clienteId, usuarioId }: Persona): Promise<void> {
  const db = new PrismaClient({ datasourceUrl: URL_DEL_DUENO });
  const hace = (ms: number) => new Date(Date.now() - ms).toISOString();
  try {
    await db.$transaction([
      db.$executeRawUnsafe("SET LOCAL session_replication_role = replica"),
      db.$executeRaw`INSERT INTO x_cuenta (cliente_id, cuenta_x_id, es_duena, duena_marcada_en)
        VALUES (${clienteId}::uuid, ${CUENTA_X}, true, now())`,
      db.$executeRaw`INSERT INTO x_autorizacion (id, cliente_id, iniciada_por, creada_en, orden, estado, confirmada_en, cuenta_x_id,
          cuenta_usuario, cuenta_nombre, permiso_sobre, llave_version, permisos, acceso_vence_en, acceso_emitido_en)
        VALUES (${randomUUID()}::uuid, ${clienteId}::uuid, ${usuarioId}::uuid, now(), 1, 'vigente', now(), ${CUENTA_X}, 'inventada',
          'Inventada', ${SOBRE}::text::jsonb, 1, ARRAY['tweet.read','users.read','offline.access'], now() + interval '1 hour', now())`,
      db.$executeRawUnsafe(altaDePersona(clienteId, usuarioId)),
      db.$executeRaw`INSERT INTO gasto_ciclo (cliente_id, servicio, inicio, fin, previo_micro, tope_propio_micro)
        VALUES (${clienteId}::uuid, 'x', date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC',
          (date_trunc('month', now() AT TIME ZONE 'UTC') + interval '1 month') AT TIME ZONE 'UTC', 0, 12000000)`,
      db.$executeRaw`INSERT INTO lectura_fuente (cliente_id, fuente, marca, marca_en, vueltas, descartadas, posible_hueco, historia_parcial)
        VALUES (${clienteId}::uuid, 'menciones', NULL, now(), 0, 0, false, false)`,
    ]);
    // Aparte y con los disparadores puestos: la base valida los parámetros, y este es válido.
    await db.$executeRaw`INSERT INTO parametro (cliente_id, clave, valor, version, autor_id, motivo)
      VALUES (${clienteId}::uuid, 'temas', ${JSON.stringify([TEMA])}::text::jsonb, 1, ${usuarioId}::uuid, 'prueba')`;
    for (let i = 1; i <= CUENTAS; i += 1) {
      const id = randomUUID();
      const creada = hace(i * ENTRE_MENCIONES_MS);
      const vence = hace(i * ENTRE_MENCIONES_MS - CONSERVACION_MS);
      await db.$executeRaw`INSERT INTO publicacion (id, cliente_id, x_id, origen, autor_x_id, tipo, creada_en, leida_en, vence_en,
          texto_sobre, llave_version)
        VALUES (${id}::uuid, ${clienteId}::uuid, ${String(i)}, 'mencion', ${String(800 + i)}, 'original', ${creada}::text::timestamptz,
          ${creada}::text::timestamptz, ${vence}::text::timestamptz, ${SOBRE}::text::jsonb, 1)`;
      await db.$executeRawUnsafe(altaDe(clienteId, {
        ...CLASIFICADA, tema: TEMA, publicacion_id: id, creada_en: creada, leida_en: creada, vence_en: vence,
        ultimo_intento_en: creada, cerrada_en: creada,
      }));
    }
  } finally {
    await db.$disconnect();
  }
}
