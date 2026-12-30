/**
 * Alta de un cliente con su llave v1, su primer usuario y la relación; opcionalmente, administrador de IDC. Todo en la
 * transacción que recibe, y cada alta queda auditada. Los ids se generan aquí (la llave se ata al del cliente).
 */
import { randomUUID } from "node:crypto";
import { generarLlaveCliente } from "@/cifrado/llave-cliente";
import type { Llavero } from "@/cifrado/llavero";
import type { Transaccion } from "@/db/con-cliente";
import { CARACTER_NO_ADMITIDO } from "@/validacion/texto";
import { ErrorComando } from "./errores";
import { exigirMigrador } from "./exigir-migrador";

const NOMBRE_MAXIMO = 120;
const CORREO_MAXIMO = 254;
const ROL_MAXIMO = 40;
const FORMA_CORREO = /^[^@\s]+@[^@\s]+$/;
const VERSION_INICIAL = 1;

export interface DatosDeAlta {
  readonly nombre: string;
  readonly correo: string;
  readonly rol: string;
  readonly administrador?: boolean;
}

/** Devuelve los datos ya limpios, o falla antes de tocar la base. */
function validar({ nombre, correo, rol, administrador = false }: DatosDeAlta) {
  const limpio = { nombre: nombre.trim(), correo: correo.trim().toLowerCase(), rol: rol.trim(), administrador };
  if (limpio.nombre.length === 0 || limpio.nombre.length > NOMBRE_MAXIMO) {
    throw new ErrorComando(`El nombre del cliente va de 1 a ${NOMBRE_MAXIMO} caracteres.`);
  }
  if (CARACTER_NO_ADMITIDO.test(limpio.nombre)) {
    throw new ErrorComando("El nombre del cliente no admite caracteres de control ni de dirección del texto.");
  }
  if (
    limpio.correo.length > CORREO_MAXIMO ||
    CARACTER_NO_ADMITIDO.test(limpio.correo) ||
    !FORMA_CORREO.test(limpio.correo)
  ) {
    throw new ErrorComando("El correo no tiene forma de correo.");
  }
  if (limpio.rol === "") throw new ErrorComando("El rol es obligatorio.");
  if (limpio.rol.length > ROL_MAXIMO) throw new ErrorComando(`El rol va de 1 a ${ROL_MAXIMO} caracteres.`);
  if (CARACTER_NO_ADMITIDO.test(limpio.rol)) {
    throw new ErrorComando("El rol no admite caracteres de control ni de dirección del texto.");
  }
  return limpio;
}

export async function altaEnTransaccion(
  tx: Transaccion,
  datos: DatosDeAlta,
  llavero: Llavero,
): Promise<{ clienteId: string; usuarioId: string }> {
  await exigirMigrador(tx);
  const { nombre, correo, rol, administrador } = validar(datos);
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
