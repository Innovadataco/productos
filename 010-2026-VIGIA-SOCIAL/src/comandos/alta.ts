/**
 * Alta de un cliente con su llave v1, su primer usuario y la relación; opcionalmente, administrador de IDC. Todo en la
 * transacción que recibe, y cada alta queda auditada. Los ids se generan aquí (la llave se ata al del cliente).
 */
import { randomUUID } from "node:crypto";
import { generarLlaveCliente } from "@/cifrado/llave-cliente";
import type { Llavero } from "@/cifrado/llavero";
import type { Transaccion } from "@/db/con-cliente";
import { normalizarCorreo } from "@/validacion/correo";
import { ROLES_CLIENTE } from "@/validacion/rol";
import { CARACTER_NO_ADMITIDO } from "@/validacion/texto";
import { ponerPlazoDeCandado, traduciendoOcupado } from "./candado";
import { bloquearComprobacion, exigirClaveParaAlta } from "./clave";
import { bloquearAdministradores } from "./cuenta/operador";
import { ErrorComando } from "./errores";
import { exigirMigrador } from "./exigir-migrador";

const NOMBRE_MAXIMO = 120;
const VERSION_INICIAL = 1;

export interface DatosDeAlta {
  readonly nombre: string;
  readonly correo: string;
  readonly rol: string;
  readonly administrador?: boolean;
}

/** Devuelve los datos ya limpios, o falla antes de tocar la base. */
function validar({ nombre, correo, rol, administrador = false }: DatosDeAlta) {
  const limpio = { nombre: nombre.trim(), rol: rol.trim(), administrador };
  if (limpio.nombre.length === 0 || limpio.nombre.length > NOMBRE_MAXIMO) {
    throw new ErrorComando(`El nombre del cliente va de 1 a ${NOMBRE_MAXIMO} caracteres.`);
  }
  if (CARACTER_NO_ADMITIDO.test(limpio.nombre)) {
    throw new ErrorComando("El nombre del cliente no admite caracteres de control ni de dirección del texto.");
  }
  const correoLimpio = normalizarCorreo(correo);
  if (!(ROLES_CLIENTE as readonly string[]).includes(limpio.rol)) {
    throw new ErrorComando(`El rol debe ser uno de: ${ROLES_CLIENTE.join(", ")}.`);
  }
  return { ...limpio, correo: correoLimpio };
}

type Alta = { clienteId: string; usuarioId: string };

export async function altaEnTransaccion(tx: Transaccion, datos: DatosDeAlta, llavero: Llavero): Promise<Alta> {
  await exigirMigrador(tx);
  const limpios = validar(datos);
  // Plazo antes de cualquier candado y el mismo aviso de ocupado que los demás comandos.
  return traduciendoOcupado(async () => {
    await ponerPlazoDeCandado(tx);
    // Antes de insertar el usuario y en el mismo orden que `cuenta:alta-admin`: con el mismo correo a la vez, tomarlo
    // después se interbloquea.
    if (limpios.administrador) await bloquearAdministradores(tx);
    // Siempre después del de administradores, y solo lo toman el alta y `clave:comprobar`: no hay cruce posible. Las
    // bajas no lo piden.
    await bloquearComprobacion(tx);
    await exigirClaveParaAlta(tx, llavero);
    return insertar(tx, limpios, llavero);
  });
}

async function insertar(
  tx: Transaccion,
  { nombre, correo, rol, administrador }: ReturnType<typeof validar>,
  llavero: Llavero,
): Promise<Alta> {
  const repetido = await tx.$queryRaw<unknown[]>`SELECT 1 AS uno FROM usuario WHERE correo = ${correo}`;
  // Genérico a propósito: no confirma qué correos existen.
  if (repetido.length > 0) throw new ErrorComando("No se pudo dar el alta.");

  const clienteId = randomUUID();
  const usuarioId = randomUUID();
  const { sobre, kidMaestra } = generarLlaveCliente(clienteId, VERSION_INICIAL, llavero);
  await tx.$executeRaw`INSERT INTO cliente (id, nombre) VALUES (${clienteId}::uuid, ${nombre})`;
  await tx.$executeRaw`INSERT INTO llave_cliente (cliente_id, version, sobre, kid_maestra)
    VALUES (${clienteId}::uuid, ${VERSION_INICIAL}, ${JSON.stringify(sobre)}::jsonb, ${kidMaestra})`;
  await tx.$executeRaw`INSERT INTO usuario (id, correo) VALUES (${usuarioId}::uuid, ${correo})`;
  await tx.$executeRaw`INSERT INTO usuario_cliente (cliente_id, usuario_id, rol)
    VALUES (${clienteId}::uuid, ${usuarioId}::uuid, ${rol})`;
  if (administrador) {
    await tx.$executeRaw`INSERT INTO administrador_idc (usuario_id) VALUES (${usuarioId}::uuid)`;
  }

  const huellas: Array<[accion: string, detalle: object | null]> = [
    ["ALTA_CLIENTE", null],
    ["ALTA_USUARIO", { usuario_id: usuarioId, rol }],
    ...(administrador ? [["ALTA_ADMIN", { usuario_id: usuarioId }] as [string, object]] : []),
  ];
  for (const [accion, detalle] of huellas) {
    const json = detalle === null ? null : JSON.stringify(detalle);
    await tx.$executeRaw`INSERT INTO auditoria (cliente_id, accion, detalle)
      VALUES (${clienteId}::uuid, ${accion}, ${json}::jsonb)`;
  }
  return { clienteId, usuarioId };
}
