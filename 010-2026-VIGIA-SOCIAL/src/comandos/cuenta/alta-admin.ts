/**
 * `cuenta:alta-admin`: crea el usuario como administrador de IDC o asciende a uno activo. Todo en la transacción que
 * recibe. El operador solo se omite cuando todavía no hay ningún administrador activo.
 */
import { randomUUID } from "node:crypto";
import type { Transaccion } from "@/db/con-cliente";
import { normalizarCorreo } from "@/validacion/correo";
import { ErrorComando } from "../errores";
import { exigirMigrador } from "../exigir-migrador";
import { bloquearAdministradores, exigirOperador } from "./operador";

export type DatosDeAltaAdmin = Readonly<{ correo: string; operador?: string | undefined }>;

async function hayAdministradorActivo(tx: Transaccion): Promise<boolean> {
  const [conteo] = await tx.$queryRaw<Array<{ n: number }>>`
    SELECT count(*)::int AS n FROM administrador_idc AS a JOIN usuario AS u ON u.id = a.usuario_id
    WHERE u.estado = 'activo'`;
  // Ante una respuesta rara se exige el operador.
  return conteo?.n !== 0;
}

/** Quién queda como actor: el operador, o nadie si es el primer administrador. */
async function actorDe(tx: Transaccion, operador: string | undefined): Promise<string | null> {
  if (operador !== undefined) return exigirOperador(tx, operador);
  if (await hayAdministradorActivo(tx)) {
    throw new ErrorComando("Falta --operador: el correo de un administrador de IDC activo.");
  }
  return null;
}

export async function altaAdminEnTransaccion(tx: Transaccion, datos: DatosDeAltaAdmin): Promise<{ usuarioId: string }> {
  const correo = normalizarCorreo(datos.correo);
  const operador = datos.operador === undefined ? undefined : normalizarCorreo(datos.operador);
  await exigirMigrador(tx);
  await bloquearAdministradores(tx);
  const actor = await actorDe(tx, operador);

  const [usuario] = await tx.$queryRaw<Array<{ id: string; estado: string; admin: boolean }>>`
    SELECT u.id::text AS id, u.estado,
           EXISTS (SELECT 1 FROM administrador_idc AS a WHERE a.usuario_id = u.id) AS admin
    FROM usuario AS u WHERE u.correo = ${correo} FOR NO KEY UPDATE OF u`;
  // Genérico a propósito: no confirma qué correos existen.
  if (usuario && usuario.estado !== "activo") throw new ErrorComando("No se pudo completar el alta de administrador.");
  if (usuario?.admin) return { usuarioId: usuario.id };

  const usuarioId = usuario?.id ?? randomUUID();
  if (!usuario) await tx.$executeRaw`INSERT INTO usuario (id, correo) VALUES (${usuarioId}::uuid, ${correo})`;
  await tx.$executeRaw`INSERT INTO administrador_idc (usuario_id) VALUES (${usuarioId}::uuid)`;
  await tx.$executeRaw`INSERT INTO auditoria_cuenta (usuario_id, actor_id, accion)
    VALUES (${usuarioId}::uuid, ${actor}::uuid, 'ALTA_ADMIN')`;
  return { usuarioId };
}
