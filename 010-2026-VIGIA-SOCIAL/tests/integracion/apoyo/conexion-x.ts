/** El escenario contra PostgreSQL que pide la batería de la conexión con X, con los roles reales. */
import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { crearAlmacenAgenteBase } from "@/conexion-x/almacen-agente-base";
import { crearAlmacenBajaBase } from "@/conexion-x/baja-base";
import { crearAlmacenWebBase } from "@/conexion-x/almacen-web-base";
import { conCliente, conClienteDeAgente } from "@/db/con-cliente";
import type { EstadoFila } from "@/conexion-x/tipos";
import { uuid, type FabricaAlmacenDeConexion, type FilaCompleta } from "../../unit/conexion-x/apoyo/escenario";
import { vaciarBase } from "./limpieza";

const cliente = (n: number) => ({ id: uuid(500 + n), usuarios: [uuid(600 + n), uuid(700 + n)] as const });
export const CLIENTES = [cliente(1), cliente(2)] as const;

export async function sembrarConexion(arranque: PrismaClient): Promise<void> {
  await vaciarBase(arranque);
  for (const [n, c] of CLIENTES.entries()) {
    await arranque.$executeRawUnsafe(`INSERT INTO cliente (id, nombre) VALUES ('${c.id}', 'Cliente Ficticio ${n + 1}')`);
    for (const [m, usuario] of c.usuarios.entries()) {
      await arranque.$executeRawUnsafe(
        `INSERT INTO usuario (id, correo) VALUES ('${usuario}', 'persona${n}${m}@ejemplo.example')`,
      );
      await arranque.$executeRawUnsafe(
        `INSERT INTO usuario_cliente (cliente_id, usuario_id, rol) VALUES ('${c.id}', '${usuario}', 'ejecutivo')`,
      );
    }
  }
}

type Cruda = Omit<FilaCompleta, "cuenta"> & {
  cuentaId: string | null;
  cuentaUsuario: string | null;
  cuentaNombre: string | null;
};

export async function volcar(arranque: PrismaClient, clienteId: string): Promise<FilaCompleta[]> {
  const filas = await arranque.$queryRaw<Cruda[]>`
    SELECT id::text AS id, cliente_id::text AS "clienteId", iniciada_por::text AS "iniciadaPor",
      creada_en AS "creadaEn", estado, motivo, permiso_sobre AS "permisoSobre", llave_version AS "llaveVersion",
      permisos, acceso_vence_en AS "accesoVenceEn", token_version AS "tokenVersion", cuenta_x_id AS "cuentaId",
      cuenta_usuario AS "cuentaUsuario", cuenta_nombre AS "cuentaNombre", vence_en AS "venceEn",
      confirmada_en AS "confirmadaEn", turno_id::text AS "turnoId", turno_vence_en AS "turnoVenceEn",
      renovacion_envios::int AS "renovacionEnvios", intentos, proximo_en AS "proximoEn",
      retiro_pedido_en AS "retiroPedidoEn", permiso_sobrante AS "permisoSobrante", revisar_en_x AS "revisarEnX",
      acceso_emitido_en AS "accesoEmitidoEn", renovacion_rechazos AS "renovacionRechazos",
      turno_aplicado::text AS "turnoAplicado", retiros_enviados AS "retirosEnviados"
    FROM x_autorizacion WHERE cliente_id = ${clienteId}::text::uuid ORDER BY orden`;
  return filas.map(({ cuentaId, cuentaUsuario, cuentaNombre, ...f }) => ({
    ...f,
    cuenta: cuentaId ? { id: cuentaId, usuario: cuentaUsuario!, nombre: cuentaNombre! } : null,
  }));
}

export interface Roles {
  readonly arranque: PrismaClient;
  /** Dos conexiones distintas por rol: las instancias se reparten entre ellas y compiten de verdad. */
  readonly webs: readonly [PrismaClient, PrismaClient];
  readonly agentes: readonly [PrismaClient, PrismaClient];
  readonly migrador: PrismaClient;
}

export function fabricaEnBase(roles: () => Roles): FabricaAlmacenDeConexion {
  return async ({ ahora, ajustes }) => {
    const { arranque, webs, agentes } = roles();
    await sembrarConexion(arranque);
    let w = 0;
    let a = 0;
    return {
      clientes: CLIENTES,
      web: (clienteId, usuarioId) => {
        const db = webs[w++ % 2]!;
        return crearAlmacenWebBase({ clienteId, ahora, ajustes, enTransaccion: (fn) => conCliente(clienteId, usuarioId, fn, db) });
      },
      agente: (clienteId) => {
        const db = agentes[a++ % 2]!;
        const enTransaccion = <T>(fn: Parameters<typeof conClienteDeAgente<T>>[1]) => conClienteDeAgente(clienteId, fn, db);
        return crearAlmacenAgenteBase({ clienteId, ahora, ajustes, enTransaccion });
      },
      baja: (clienteId) =>
        crearAlmacenBajaBase({ clienteId, ahora, enTransaccion: (fn) => roles().migrador.$transaction(fn) }),
      volcar: (clienteId) => volcar(arranque, clienteId),
      cuentaFija: async (clienteId) => {
        const [c] = await arranque.$queryRaw<Array<{ id: string }>>`
          SELECT cuenta_x_id AS id FROM x_cuenta WHERE cliente_id = ${clienteId}::text::uuid`;
        return c?.id ?? null;
      },
      fijarCuenta: async (clienteId, cuentaXId) => {
        // El id no se actualiza: cambiar de cuenta es borrar e insertar.
        await arranque.$transaction([
          arranque.$executeRaw`DELETE FROM x_cuenta WHERE cliente_id = ${clienteId}::text::uuid`,
          arranque.$executeRaw`INSERT INTO x_cuenta (cliente_id, cuenta_x_id)
            VALUES (${clienteId}::text::uuid, ${cuentaXId}::text)`,
        ]);
      },
      marcarDuena: async (clienteId) => {
        await arranque.$executeRaw`UPDATE x_cuenta SET es_duena = true, duena_marcada_en = now()
          WHERE cliente_id = ${clienteId}::text::uuid`;
      },
    };
  };
}

const SOBRE = `'{"v":1,"kid":"v1","iv":"aXY=","tag":"dGFn","ct":"x"}'::jsonb`;
const PERMISO = `${SOBRE}, 1, ARRAY['tweet.read','users.read','offline.access'], now() + interval '1 hour', now()`;
const HORA = "now() + interval '1 hour'";
const CUENTA = "'1234567890', 'inventada', 'Inventada'";
const CON_PERMISO = "permiso_sobre, llave_version, permisos, acceso_vence_en, acceso_emitido_en";

/** Columnas y valores propios de cada estado. `por_retirar` va con un envío o con ninguno. */
function propias(estado: EstadoFila, enviados: number): [string, string] {
  if (estado === "canjeando") return ["vence_en", HORA];
  if (estado === "identificando") return [`${CON_PERMISO}, vence_en`, `${PERMISO}, ${HORA}`];
  const conCuenta = `${CON_PERMISO}, cuenta_x_id, cuenta_usuario, cuenta_nombre`;
  if (estado === "por_confirmar") return [`${conCuenta}, vence_en`, `${PERMISO}, ${CUENTA}, ${HORA}`];
  if (estado === "vigente") return [`${conCuenta}, confirmada_en`, `${PERMISO}, ${CUENTA}, now()`];
  if (estado === "por_retirar") {
    return [`${CON_PERMISO}, motivo, retiro_pedido_en, retiros_enviados`, `${PERMISO}, 'pedido', now(), ${enviados}`];
  }
  return ["motivo", "'pedido'"];
}

/** La cuenta fija, un intento y una autorización en `estado`. Con `session_replication_role = replica`. */
export async function sembrarFilasX(
  tx: Prisma.TransactionClient,
  c: (typeof CLIENTES)[number],
  n: number,
  estado: EstadoFila,
  enviados = 0,
): Promise<void> {
  const [columnas, valores] = propias(estado, enviados);
  const usuario = c.usuarios[0];
  await tx.$executeRawUnsafe(`INSERT INTO x_cuenta (cliente_id, cuenta_x_id) VALUES ('${c.id}', '1234567890')`);
  await tx.$executeRawUnsafe(`INSERT INTO x_intento (id, cliente_id, usuario_id, state_huella, sesion_huella,
    verificador_sobre, llave_version, creado_en, vence_en) VALUES ('${randomUUID()}', '${c.id}', '${usuario}',
    decode(repeat('0${n}', 32), 'hex'), decode(repeat('0${n}', 32), 'hex'), ${SOBRE}, 1, now(),
    now() + interval '5 minutes')`);
  await tx.$executeRawUnsafe(`INSERT INTO x_autorizacion (id, cliente_id, iniciada_por, creada_en, orden, estado,
    ${columnas}) VALUES ('${randomUUID()}', '${c.id}', '${usuario}', now(), 1, '${estado}', ${valores})`);
}
