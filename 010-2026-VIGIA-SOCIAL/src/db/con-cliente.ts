/**
 * La única puerta a los datos de un cliente: abre una transacción, fija `app.cliente_id` y `app.usuario_id` SOLO para
 * ella (is_local=true) y corre la función con esa transacción. Las políticas de fila filtran por esas variables.
 *
 * `vs010_cliente_actual()` exige además, en cada sentencia, que el cliente y el usuario estén activos y que el usuario
 * sea miembro o administrador de IDC: si no, 0 filas. El agente no es un usuario y entra por `conClienteDeAgente`; la
 * exención la decide la base por el rol conectado, así que la app que la use no ve nada.
 *
 * Protege contra un olvido en el código, no contra una app comprometida.
 *
 * Reglas: ninguna llamada de red dentro de la función (la transacción retiene una conexión) y dentro de ella se usa
 * la transacción recibida, nunca otro cliente de Prisma.
 */
import type { Prisma, PrismaClient } from "@prisma/client";
import { exigirUuid } from "@/validacion/uuid";
import type { RolDeBase } from "./comprobar-rol";
import { baseDe } from "./prisma";

/** La transacción que reciben las funciones. Fuera de src/db se usa este tipo, no el de Prisma. */
export type Transaccion = Prisma.TransactionClient;

const MS_POR_SEGUNDO = 1e3;
/** Cuánto se espera una conexión libre antes de fallar. */
export const ESPERA_MAXIMA_MS = 2 * MS_POR_SEGUNDO;
/** Cuánto puede durar la transacción: son cortas. */
export const PLAZO_TRANSACCION_MS = 5 * MS_POR_SEGUNDO;

type Base = Pick<PrismaClient, "$transaction">;

/** La de la web: con un usuario, siempre. */
export async function conCliente<T>(
  clienteId: string,
  usuarioId: string,
  fn: (tx: Transaccion) => Promise<T>,
  db?: Base,
): Promise<T> {
  exigirUuid(clienteId, "cliente");
  exigirUuid(usuarioId, "usuario");
  return enTransaccionDeCliente(
    "vs010_app",
    clienteId,
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.usuario_id', ${usuarioId}::text, true)`;
      return fn(tx);
    },
    db,
  );
}

/** La del agente: sin usuario. */
export async function conClienteDeAgente<T>(clienteId: string, fn: (tx: Transaccion) => Promise<T>, db?: Base): Promise<T> {
  exigirUuid(clienteId, "cliente");
  return enTransaccionDeCliente("vs010_agente", clienteId, fn, db);
}

/**
 * `true` si la transacción se abrió para ese cliente, esté activo o no: `vs010_cliente_actual()` da nulo con el
 * cliente inactivo. No dice que se vea algo suyo; eso lo deciden las políticas de fila.
 */
export async function esTransaccionDe(tx: Transaccion, clienteId: string): Promise<boolean> {
  const [fijado] = await tx.$queryRaw<Array<{ es: boolean | null }>>`
    SELECT NULLIF(pg_catalog.current_setting('app.cliente_id', true), '')::uuid = ${clienteId}::text::uuid AS es`;
  return fijado?.es === true;
}

/** A quién atiende el agente: solo ids. Con otro rol, la base la niega. */
export async function clientesActivos(db?: Pick<PrismaClient, "$queryRaw">): Promise<readonly string[]> {
  const base = db ?? (await baseDe("vs010_agente"));
  const filas = await base.$queryRaw<Array<{ id: string }>>`
    SELECT c::text AS id FROM public.vs010_clientes_activos() c ORDER BY c`;
  return filas.map((f) => f.id);
}

/**
 * Borra lo vencido de avisos, de cualquier cliente y sin nada de ellos: solo dice cuántas filas. No espera a nadie.
 */
export async function purgarAvisos(db?: Base): Promise<number> {
  const base = db ?? (await baseDe("vs010_agente"));
  return base.$transaction(
    async (tx) => {
      const [fila] = await tx.$queryRaw<Array<{ borradas: number }>>`SELECT public.vs010_aviso_purgar() AS borradas`;
      return fila?.borradas ?? 0;
    },
    { maxWait: ESPERA_MAXIMA_MS, timeout: PLAZO_TRANSACCION_MS },
  );
}

/**
 * Las comprobaciones de la clave maestra: de ningún cliente y sin nada de ellos. El agente solo consulta tres cosas sin
 * un cliente fijado: esta, `clientesActivos` y `purgarAvisos`.
 */
export async function comprobacionesDeClave(
  db?: Pick<PrismaClient, "$queryRaw">,
): Promise<ReadonlyArray<{ version: string; sobre: unknown }>> {
  const base = db ?? (await baseDe("vs010_agente"));
  return base.$queryRaw<Array<{ version: string; sobre: unknown }>>`
    SELECT version, sobre FROM clave_maestra_comprobacion ORDER BY version`;
}

/** `db` es para las pruebas. Sin él, el cliente del rol, comprobado. */
async function enTransaccionDeCliente<T>(
  rol: RolDeBase,
  clienteId: string,
  fn: (tx: Transaccion) => Promise<T>,
  db?: Base,
): Promise<T> {
  return (db ?? (await baseDe(rol))).$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.cliente_id', ${clienteId}::text, true)`;
      return fn(tx);
    },
    { maxWait: ESPERA_MAXIMA_MS, timeout: PLAZO_TRANSACCION_MS },
  );
}
