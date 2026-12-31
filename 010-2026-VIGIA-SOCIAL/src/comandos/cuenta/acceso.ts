/**
 * `cuenta:acceso`: crea un enlace para registrar el equipo. A la base va solo la huella del código; el enlace se escribe
 * una vez y únicamente cuando la transacción ya quedó confirmada.
 */
import { RUTA_PRIMERA_VEZ } from "@/acceso/contrato";
import { leerConfiguracionDeAcceso } from "@/config/acceso";
import type { Transaccion } from "@/db/con-cliente";
import { nuevoTokenConHuella } from "@/sesion/token";
import { normalizarCorreo } from "@/validacion/correo";
import { ErrorComando } from "../errores";
import { exigirMigrador } from "../exigir-migrador";
import { bloquearAdministradores, exigirOperador } from "./operador";

export type DatosDeAcceso = Readonly<{ correo: string; operador: string }>;

type Dependencias = Readonly<{
  env: Record<string, string | undefined>;
  /** Devuelve solo después de confirmar; si no se confirma, lanza. */
  transaccion: <T>(fn: (tx: Transaccion) => Promise<T>) => Promise<T>;
  escribir: (texto: string) => unknown;
}>;

/** Cierra el enlace anterior del usuario, crea el nuevo y devuelve cuándo vence. */
async function enlaceEnTransaccion(tx: Transaccion, { correo, operador }: DatosDeAcceso, huella: Buffer): Promise<Date> {
  await exigirMigrador(tx);
  await bloquearAdministradores(tx);
  const actor = await exigirOperador(tx, operador);
  // La fila queda tomada: una baja a la vez espera, o esta consulta la espera y ya no lo encuentra.
  const [usuario] = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT u.id::text AS id FROM usuario AS u WHERE u.correo = ${correo} AND u.estado = 'activo' FOR NO KEY UPDATE OF u`;
  // El mismo mensaje para quien no existe y para quien está de baja.
  if (!usuario) throw new ErrorComando("No se pudo crear el enlace.");
  const [fila] = await tx.$queryRaw<Array<{ vence: unknown }>>`
    SELECT public.vs010_enlace_crear(${usuario.id}::uuid, ${huella}::bytea, ${actor}::uuid) AS vence`;
  if (!(fila?.vence instanceof Date)) throw new ErrorComando("La base no devolvió el vencimiento del enlace.");
  return fila.vence;
}

export async function crearAcceso(datos: DatosDeAcceso, { env, transaccion, escribir }: Dependencias): Promise<void> {
  const configuracion = leerConfiguracionDeAcceso(env);
  if (configuracion.estado !== "lista") {
    throw new ErrorComando(`Falta ${configuracion.variables.join(" y ")}: sin eso no hay a dónde apuntar el enlace.`);
  }
  const limpios = { correo: normalizarCorreo(datos.correo), operador: normalizarCorreo(datos.operador) };
  const { token, huella } = nuevoTokenConHuella();
  const vence = await transaccion((tx) => enlaceEnTransaccion(tx, limpios, huella));
  escribir(
    `${configuracion.origen}${RUTA_PRIMERA_VEZ}#${token}\n` +
      `Vence el ${vence.toISOString()} (UTC). Sirve una sola vez y reemplaza al enlace anterior.\n`,
  );
}
