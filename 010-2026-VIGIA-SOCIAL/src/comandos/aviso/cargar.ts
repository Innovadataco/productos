/**
 * `aviso:cargar`: IDC deja puesto el número de una persona. Queda por aceptar: no es destino hasta que ella acepte y
 * escriba el código en Vigía. Corre como vs010_migrador, y lo que imprime solo lleva los dos últimos dígitos.
 */
import { randomUUID } from "node:crypto";
import { abrirLlaves, llaveVigente } from "@/avisos/llaves";
import { cifrarNumero, normalizarNumero, REGLA_COLOMBIA, terminaEn, type ReglaDeNumero } from "@/avisos/numero";
import type { Llavero } from "@/cifrado/llavero";
import type { Transaccion } from "@/db/con-cliente";
import { normalizarCorreo } from "@/validacion/correo";
import { exigirUuid } from "@/validacion/uuid";
import { enTurnoDeCuentas } from "../cuenta/operador";
import { ErrorComando } from "../errores";

export type DatosDeCarga = Readonly<{ clienteId: string; correo: string; operador: string }>;
export type Cargado = Readonly<{ usuarioId: string; terminaEn: string }>;

const NO_ES_MIEMBRO = "Esa persona no es miembro activo de ese cliente: no se cambió nada.";
const YA_CONFIRMADO = "Esa persona ya tiene un número confirmado: lo cambia desde Vigía. No se cambió nada.";

async function miembroSinNumero(tx: Transaccion, clienteId: string, correo: string): Promise<string> {
  const [persona] = await tx.$queryRaw<Array<{ id: string; confirmado: boolean }>>`
    SELECT u.id::text AS id, EXISTS (SELECT 1 FROM aviso_destino AS d
        WHERE d.cliente_id = c.id AND d.usuario_id = u.id) AS confirmado
    FROM usuario AS u
    JOIN usuario_cliente AS r ON r.usuario_id = u.id
    JOIN cliente AS c ON c.id = r.cliente_id
    WHERE u.correo = ${correo} AND u.estado = 'activo' AND c.id = ${clienteId}::uuid AND c.estado = 'activo'`;
  if (!persona) throw new ErrorComando(NO_ES_MIEMBRO);
  if (persona.confirmado) throw new ErrorComando(YA_CONFIRMADO);
  return persona.id;
}

export async function cargarAvisoEnTransaccion(
  tx: Transaccion,
  datos: DatosDeCarga,
  numero: string,
  llavero: Llavero,
  regla: ReglaDeNumero = REGLA_COLOMBIA,
): Promise<Cargado> {
  const { clienteId } = datos;
  exigirUuid(clienteId, "cliente");
  const correo = normalizarCorreo(datos.correo);
  const operador = normalizarCorreo(datos.operador);
  const normalizado = normalizarNumero(numero, regla);
  return enTurnoDeCuentas(tx, operador, async (actorId) => {
    const usuarioId = await miembroSinNumero(tx, clienteId, correo);
    const { version, llave } = llaveVigente(await abrirLlaves(tx, clienteId, llavero));
    const sobre = JSON.stringify(cifrarNumero(normalizado, { clienteId, usuarioId, version }, llave));
    const ultimos = terminaEn(normalizado);
    await tx.$executeRaw`INSERT INTO aviso_solicitud
      (id, cliente_id, usuario_id, numero_sobre, llave_version, ultimos, estado)
      VALUES (${randomUUID()}::uuid, ${clienteId}::uuid, ${usuarioId}::uuid, ${sobre}::jsonb, ${version}::integer,
        ${ultimos}, 'por_aceptar')`;
    await tx.$executeRaw`INSERT INTO auditoria_cuenta (usuario_id, actor_id, accion)
      VALUES (${usuarioId}::uuid, ${actorId}::uuid, 'AVISO_CARGADO')`;
    return { usuarioId, terminaEn: ultimos };
  });
}
