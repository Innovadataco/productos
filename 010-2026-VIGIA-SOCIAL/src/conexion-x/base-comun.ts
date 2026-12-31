/**
 * Lo que comparten los dos almacenes sobre PostgreSQL. Cada operación es UNA transacción corta, sin red, que
 * empieza tomando el bloqueo del cliente: comprobar y escribir son un solo paso. Además, cada `UPDATE` repite en su
 * condición el estado que leyó. El reloj entra por parámetro.
 */
import type { Transaccion } from "@/db/con-cliente";
import { ErrorMostrable } from "@/errores";
import type { EnTransaccion } from "@/gasto/transaccion";
import { PERMISOS } from "@/x/permisos";
import type { PermisoCifrado } from "./almacen";
import type { AjustesConexion } from "./tipos";

export interface DepsBaseX {
  /** Ya con su cliente fijado (y, en la web, su usuario). */
  readonly enTransaccion: EnTransaccion;
  readonly ahora: () => Date;
  readonly ajustes: AjustesConexion;
}

/** El mismo que toma la baja (0049). */
export async function bloquearConexion(tx: Transaccion, clienteId?: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'vs010:conexion-x:' || COALESCE(${clienteId ?? null}::text, vs010_cliente_actual()::text), 0))`;
}

export const conBloqueo = <T>(d: DepsBaseX, fn: (tx: Transaccion) => Promise<T>): Promise<T> =>
  d.enTransaccion(async (tx) => {
    await bloquearConexion(tx);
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
  proximo_en: "text::timestamptz", retiro_pedido_en: "text::timestamptz", retiros_enviados: "int",
  permiso_sobrante: "boolean", revisar_en_x: "boolean",
} as const;

export type Cambios = Partial<Record<keyof typeof TIPOS, unknown>>;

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
  const asignaciones = (Object.keys(cambios) as (keyof typeof TIPOS)[]).map((columna) => {
    if (!Object.hasOwn(TIPOS, columna)) throw new ErrorMostrable("Columna de la conexión desconocida.");
    const valor = cambios[columna];
    if (valor === null || valor === undefined) return `${columna} = NULL`;
    const marca = `$${valores.push(valorDe(columna, valor))}::${TIPOS[columna]}`;
    return `${columna} = ${columna === "permisos" ? `string_to_array(${marca}, ',')` : marca}`;
  });
  const donde = `id = $${valores.push(fila.id)}::text::uuid AND estado = $${valores.push(fila.estado)}::text`;
  const sql = `UPDATE x_autorizacion SET ${asignaciones.join(", ")} WHERE ${donde}`;
  return (await tx.$executeRawUnsafe(sql, ...valores)) === 1;
}
