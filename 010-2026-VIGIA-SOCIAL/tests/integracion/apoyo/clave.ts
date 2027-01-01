/** Siembras para las pruebas de la clave maestra, escritas por el superusuario. Datos inventados. */
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { sellarComprobacion } from "@/cifrado/comprobacion";
import type { Llavero } from "@/cifrado/llavero";
import { HUELLA, SOBRE } from "./avisos";
import type { CLIENTES } from "./conexion-x";

type Cliente = (typeof CLIENTES)[number];

export async function sembrarComprobacion(db: PrismaClient, llavero: Llavero): Promise<void> {
  const sobre = JSON.stringify(sellarComprobacion(llavero.activa, llavero));
  await db.$executeRaw`INSERT INTO clave_maestra_comprobacion (version, sobre)
    VALUES (${llavero.activa}, ${sobre}::text::jsonb)`;
}

export const ejecutarSinDisparadores = (db: PrismaClient, sentencias: readonly string[]) =>
  db.$transaction([
    db.$executeRawUnsafe("SET LOCAL session_replication_role = replica"),
    ...sentencias.map((s) => db.$executeRawUnsafe(s)),
  ]);

/**
 * Lo vencido de las conexiones que solo limpia una ronda con la clave comprobada: un intento de conexión y una
 * autorización que se quedó canjeando. El cliente no puede tener otra abierta.
 */
export function conexionAMediasVencida(cliente: Cliente): string[] {
  const [usuario] = cliente.usuarios;
  return [
    `INSERT INTO x_intento (id, cliente_id, usuario_id, state_huella, sesion_huella, verificador_sobre, llave_version,
       creado_en, vence_en)
     VALUES ('${randomUUID()}', '${cliente.id}', '${usuario}', ${HUELLA("1")}, ${HUELLA("2")}, ${SOBRE}, 1,
       now() - interval '30 hours', now() - interval '30 hours' + interval '10 minutes')`,
    `INSERT INTO x_autorizacion (id, cliente_id, iniciada_por, creada_en, orden, estado, vence_en)
     VALUES ('${randomUUID()}', '${cliente.id}', '${usuario}', now() - interval '30 hours', 2, 'canjeando',
       now() - interval '29 hours')`,
  ];
}

/** Los ids de los intentos de código sembrados: el de la solicitud vencida y el de la viva. */
export const INTENTO_VENCIDO = "00000000-0000-4000-8000-0000000000e1";
export const INTENTO_VIVO = "00000000-0000-4000-8000-0000000000e2";

/**
 * Avisos de un cliente: una solicitud vencida y otra viva, cada una con un intento de código; un destino, y una
 * despedida vencida y otra viva.
 */
export function avisosPorVencer(cliente: Cliente): string[] {
  const [u0, u1] = cliente.usuarios;
  const [ac0, ac1, vencida, viva] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  const aceptacion = (id: string, usuario: string) =>
    `INSERT INTO aviso_aceptacion (id, cliente_id, usuario_id, texto_version, texto, aceptada_en)
     VALUES ('${id}', '${cliente.id}', '${usuario}', 1, 'texto', now())`;
  const solicitud = (id: string, usuario: string, ac: string, hace: string) =>
    `INSERT INTO aviso_solicitud (id, cliente_id, usuario_id, aceptacion_id, numero_sobre, llave_version, estado,
       pedida_en)
     VALUES ('${id}', '${cliente.id}', '${usuario}', '${ac}', ${SOBRE}, 1, 'pedida', now() - interval '${hace}')`;
  const intento = (id: string, usuario: string, de: string, hace: string) =>
    `INSERT INTO aviso_intento (id, cliente_id, usuario_id, solicitud_id, codigo_huella, escrito_en)
     VALUES ('${id}', '${cliente.id}', '${usuario}', '${de}', ${HUELLA("c")}, now() - interval '${hace}')`;
  const despedida = (hace: string) =>
    `INSERT INTO aviso_despedida (id, cliente_id, usuario_id, numero_sobre, llave_version, numero_huella, creada_en,
       vence_en)
     VALUES ('${randomUUID()}', '${cliente.id}', '${u0}', ${SOBRE}, 1, ${HUELLA("d")},
       now() - interval '${hace}', now() - interval '${hace}' + interval '24 hours')`;
  return [
    aceptacion(ac0, u0), aceptacion(ac1, u1),
    solicitud(vencida, u0, ac0, "30 hours"), solicitud(viva, u1, ac1, "1 minute"),
    intento(INTENTO_VENCIDO, u0, vencida, "30 hours"), intento(INTENTO_VIVO, u1, viva, "1 minute"),
    `INSERT INTO aviso_destino (cliente_id, usuario_id, numero_sobre, llave_version, ultimos, numero_huella,
       aceptacion_id, confirmado_en)
     VALUES ('${cliente.id}', '${u0}', ${SOBRE}, 1, '12', ${HUELLA("e")}, '${ac0}', now())`,
    despedida("30 hours"), despedida("1 hour"),
  ];
}

export const PICO_RECIENTE = "00000000-0000-4000-8000-0000000000f2";
const PICO_VIEJO = "00000000-0000-4000-8000-0000000000f1";

/** Un aviso suelto en la cola con más de los 30 días que se conservan: lo borra la purga del ciclo «avisar». */
export const avisoViejoEnCola = (clienteId: string): string =>
  `INSERT INTO aviso_cola (cliente_id, tipo, en) VALUES ('${clienteId}', 'corte', now() - interval '31 days')`;

/** La cola del ciclo «avisar»: un aviso suelto y un pico cerrado con el suyo, ya vencidos, y otro pico reciente. */
export function colaPorPurgar(clienteId: string): string[] {
  const pico = (id: string, hace: string) =>
    `INSERT INTO aviso_pico (id, cliente_id, abierto_en, ultima_alerta_en, cerrado_en)
     VALUES ('${id}', '${clienteId}', now() - interval '${hace}', now() - interval '${hace}',
       now() - interval '${hace}')`;
  const suAviso = (id: string, hace: string) =>
    `INSERT INTO aviso_cola (cliente_id, tipo, pico_id, en)
     VALUES ('${clienteId}', 'alerta', '${id}', now() - interval '${hace}')`;
  return [
    avisoViejoEnCola(clienteId),
    pico(PICO_VIEJO, "31 days"), suAviso(PICO_VIEJO, "31 days"),
    pico(PICO_RECIENTE, "1 day"), suAviso(PICO_RECIENTE, "1 day"),
  ];
}
