/**
 * Lo que comparten los dos almacenes sobre PostgreSQL. Cada operación es UNA transacción corta, sin red, que
 * empieza tomando el bloqueo del cliente: comprobar y escribir son un solo paso. Además, cada `UPDATE` repite en su
 * condición el estado que leyó. El reloj entra por parámetro.
 */
import { esTransaccionDe, type Transaccion } from "@/db/con-cliente";
import type { Sobre } from "@/cifrado/sobre";
import { ErrorMostrable } from "@/errores";
import type { EnTransaccion } from "@/gasto/transaccion";
import { PERMISOS } from "@/x/permisos";
import type { PermisoCifrado } from "./almacen";
import type { AjustesConexion } from "./tipos";

export interface DepsBaseX {
  /** Ya con su cliente fijado (y, en la web, su usuario). */
  readonly enTransaccion: EnTransaccion;
  readonly ahora: () => Date;
  /** El mismo que fija `enTransaccion`: con él se toma el bloqueo. */
  readonly clienteId: string;
  readonly ajustes: AjustesConexion;
}

/** Por su nombre, el mismo que toma la baja (0049). Solo para los comandos: la web no puede tomar candados por nombre. */
export async function bloquearConexion(tx: Transaccion, clienteId: string): Promise<void> {
  // `pg_advisory_xact_lock(NULL)` no toma nada y no avisa.
  if (!clienteId) throw new ErrorMostrable("Falta el cliente para el bloqueo de la conexión.");
  await tx.$executeRaw`SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'vs010:conexion-x:' || ${clienteId}::uuid::text, 0))`;
}

/**
 * Las sentencias nombran a `clienteId`; el bloqueo es el del cliente de la transacción: si es otro, no se sigue. Con él ya
 * inactivo sí se sigue: guardar debe decir «turno_perdido» para que se retire el permiso nuevo, no lanzar y dejarlo
 * vivo.
 */
async function exigirClienteFijado(tx: Transaccion, clienteId: string): Promise<void> {
  if (!(await esTransaccionDe(tx, clienteId))) {
    throw new ErrorMostrable("La transacción no es del cliente de la conexión con X.");
  }
}

export const conBloqueo = <T>(d: DepsBaseX, fn: (tx: Transaccion) => Promise<T>): Promise<T> =>
  d.enTransaccion(async (tx) => {
    await exigirClienteFijado(tx, d.clienteId);
    await tx.$executeRaw`SELECT public.vs010_x_candado()`;
    return fn(tx);
  });

export function exigirPermisos({ permisos }: PermisoCifrado): void {
  const exactos = permisos.length === PERMISOS.length && PERMISOS.every((p) => permisos.includes(p));
  if (!exactos) throw new ErrorMostrable("El permiso no es exactamente el de lectura.");
}

/** Lista cerrada de las columnas que se escriben, con su tipo: los nombres nunca vienen de fuera. */
const TIPOS = {
  estado: "text", motivo: "text", permiso_sobre: "text::jsonb", llave_version: "int", permisos: "text",
  acceso_vence_en: "text::timestamptz", acceso_emitido_en: "text::timestamptz", token_version: "int",
  cuenta_x_id: "text", cuenta_usuario: "text", cuenta_nombre: "text", vence_en: "text::timestamptz",
  confirmada_en: "text::timestamptz", turno_id: "text::uuid", turno_vence_en: "text::timestamptz",
  turno_aplicado: "text::uuid", renovacion_envios: "int", renovacion_rechazos: "int", intentos: "int",
  proximo_en: "text::timestamptz", retiros_enviados: "int",
  permiso_sobrante: "boolean", revisar_en_x: "boolean",
  retiro_renovacion_en: "text::timestamptz", retiro_renovacion_estado: "int", retiro_renovacion_error: "text",
  retiro_acceso_en: "text::timestamptz", retiro_acceso_estado: "int", retiro_acceso_error: "text",
  retiro_comprobacion_en: "text::timestamptz", retiro_comprobacion_estado: "int",
} as const;

type ValorDe<T extends string> = T extends "int" ? number
  : T extends "boolean" ? boolean
  : T extends "text::timestamptz" ? Date
  : T extends "text::jsonb" ? Sobre
  : string;

/** `null` escribe NULL; una columna ausente o `undefined` no se toca. */
export type Cambios = {
  readonly [C in Exclude<keyof typeof TIPOS, "permisos">]?: ValorDe<(typeof TIPOS)[C]> | null;
} & { readonly permisos?: readonly string[] | null };

const valorDe = (columna: keyof typeof TIPOS, valor: unknown): unknown => {
  if (valor instanceof Date) return valor.toISOString();
  if (columna === "permiso_sobre") return JSON.stringify(valor);
  return columna === "permisos" ? (valor as readonly string[]).join(",") : valor;
};

/** Cambia una fila solo si sigue en `estado`. Devuelve si la cambió. */
export async function cambiarFila(
  tx: Transaccion,
  fila: { readonly id: string; readonly estado: string },
  cambios: Cambios,
): Promise<boolean> {
  const valores: unknown[] = [];
  const columnas = (Object.keys(cambios) as (keyof typeof TIPOS)[]).filter((c) => cambios[c] !== undefined);
  const asignaciones = columnas.map((columna) => {
    if (!Object.hasOwn(TIPOS, columna)) throw new ErrorMostrable("Columna de la conexión desconocida.");
    const valor = cambios[columna];
    if (valor === null) return `${columna} = NULL`;
    const marca = `$${valores.push(valorDe(columna, valor))}::${TIPOS[columna]}`;
    return `${columna} = ${columna === "permisos" ? `string_to_array(${marca}, ',')` : marca}`;
  });
  const donde = `id = $${valores.push(fila.id)}::text::uuid AND estado = $${valores.push(fila.estado)}::text`;
  const sql = `UPDATE x_autorizacion SET ${asignaciones.join(", ")} WHERE ${donde}`;
  return (await tx.$executeRawUnsafe(sql, ...valores)) === 1;
}
