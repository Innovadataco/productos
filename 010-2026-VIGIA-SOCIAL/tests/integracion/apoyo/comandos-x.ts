/**
 * Lo que comparten las pruebas de los comandos de la conexión con X: un cliente con algo en cada tabla y el agente,
 * simulado moviendo filas con su rol. No se llama a X. Datos inventados.
 */
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { darDeBajaCliente } from "@/comandos/baja-cliente";
import { crearAlmacenAgenteBase } from "@/conexion-x/almacen-agente-base";
import type { ResultadoDeRetiro } from "@/conexion-x/almacen";
import { SIN_CONSTANCIA, trasComprobar, trasEnviar, type Constancia } from "@/conexion-x/constancia";
import { AJUSTES_CONEXION, type EstadoFila } from "@/conexion-x/tipos";
import { conClienteDeAgente, type Transaccion } from "@/db/con-cliente";
import { altaDePersona, altaDeTotal, CLASIFICADA, sembrarAnalisis } from "./analisis";
import { filasDe } from "./avisos";
import { CLIENTES, sembrarConexion, sembrarFilasX } from "./conexion-x";
import { sembrarLectura } from "./lectura";

const [A] = CLIENTES;

/** Los dos clientes con algo en cada tabla que lleva `cliente_id`; el A con su conexión en `estado`. */
export async function sembrarTodo(arranque: PrismaClient, estado: EstadoFila, enviados = 0): Promise<void> {
  await sembrarConexion(arranque);
  for (const [n, c] of CLIENTES.entries()) {
    await sembrarLectura(arranque, c.id, { propias: 3, menciones: 2 });
    await sembrarAnalisis(arranque, c.id);
    await sembrarAnalisis(arranque, c.id, CLASIFICADA);
    for (const sentencia of [
      altaDeTotal(c.id),
      altaDePersona(c.id, c.usuarios[0]),
      `INSERT INTO llave_cliente (cliente_id, version, sobre, kid_maestra) VALUES ('${c.id}', 1, '{}', 'ficticia')`,
      `INSERT INTO parametro (cliente_id, clave, valor, version, autor_id, motivo)
       VALUES ('${c.id}', 'temas', '["uno"]', 1, '${c.usuarios[0]}', 'prueba')`,
      `INSERT INTO x_estado (cliente_id) VALUES ('${c.id}')`,
      `INSERT INTO gasto_ciclo (cliente_id, servicio, inicio, fin, tope_propio_micro)
       VALUES ('${c.id}', 'x', '2030-01-07T00:00:00Z', '2030-02-07T00:00:00Z', 100)`,
      `INSERT INTO gasto_reserva (cliente_id, servicio, ciclo_inicio, dia, abierta_en, peor_micro, propio)
       VALUES ('${c.id}', 'x', '2030-01-07T00:00:00Z', '2030-01-08', '2030-01-08T01:00:00Z', 10, false)`,
      `INSERT INTO auditoria (cliente_id, accion) VALUES ('${c.id}', 'ALTA_CLIENTE')`,
      `INSERT INTO aviso_pico (id, cliente_id, abierto_en, ultima_alerta_en) VALUES ('${c.id}', '${c.id}', now(), now())`,
      `INSERT INTO aviso_cola (id, cliente_id, tipo, pico_id) VALUES ('${c.id}', '${c.id}', 'alerta', '${c.id}')`,
      `INSERT INTO aviso_envio (id, cliente_id, aviso_id, usuario_id, canal, estado, intento)
       VALUES ('${c.id}', '${c.id}', '${c.id}', '${c.usuarios[0]}', 'simulado', 'enviado', 1)`,
      `INSERT INTO aviso_mensaje (envio_id, intento, cliente_id, usuario_id, tipo, dia, en, resultado)
       VALUES ('${c.id}', 1, '${c.id}', '${c.usuarios[0]}', 'alerta', now()::date, now(), 'enviado')`,
    ]) {
      await arranque.$executeRawUnsafe(sentencia);
    }
    await arranque.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
      await sembrarFilasX(tx, c, n, n === 0 ? estado : "vigente", n === 0 ? enviados : 0);
      for (const s of filasDe({ cliente: c.id, usuario: c.usuarios[0] }, n)) await tx.$executeRawUnsafe(s);
    });
  }
}

/** El agente del cliente A; `adelanto` corre su reloj, para los reintentos y el plazo de abandono. */
export function agenteDe(db: PrismaClient, adelanto: () => number = () => 0) {
  return crearAlmacenAgenteBase({
    clienteId: A.id, ahora: () => new Date(Date.now() + adelanto()), ajustes: AJUSTES_CONEXION,
    enTransaccion: (fn) => conClienteDeAgente(A.id, fn, db),
  });
}

/**
 * Lo que dice X en una ronda: confirma lo que se le envía, que como en el agente es solo lo que no constaba, y la
 * comprobación da `comprobacion` (`null`: no se supo).
 */
export function dijoX(antes: Constancia, comprobacion: number | null, ahora = new Date()): Constancia {
  const dicho = { confirmado: true, estado: 200, error: null, salio: true };
  const enviados = {
    ...(antes.renovacion.en ? {} : { renovacion: dicho }),
    ...(antes.acceso.en ? {} : { acceso: dicho }),
  };
  return trasComprobar(trasEnviar(antes, enviados, ahora), comprobacion, ahora);
}

/** Una ronda de la cola del agente, sin red: anota `segun` lo que ya constaba. Devuelve lo que quedó anotado. */
export async function ronda(
  agente: ReturnType<typeof agenteDe>,
  segun: (antes: Constancia) => Constancia | "no_confirmado",
): Promise<Constancia | null> {
  const turno = randomUUID();
  const fila = await agente.tomarRetiro(turno);
  if (!fila) return null;
  const dicho = segun(fila.constancia);
  const constancia = dicho === "no_confirmado" ? SIN_CONSTANCIA : dicho;
  const resultado: ResultadoDeRetiro = { clase: "intentado", salio: true, constancia };
  await agente.terminarRetiro(turno, resultado);
  return constancia;
}

/**
 * La baja del comando con el reloj en la mano: parado, solo avanza al esperar. `alEsperar` es lo que pasa mientras.
 */
export function bajaConReloj(
  migrador: PrismaClient,
  alEsperar: (vuelta: number) => Promise<unknown> = async () => {},
) {
  const inicio = Date.now();
  let pasado = 0;
  let vueltas = 0;
  const avisos: string[] = [];
  const deps = {
    avisar: (texto: string) => avisos.push(texto),
    transaccion: <T>(fn: (tx: Transaccion) => Promise<T>) => migrador.$transaction(fn, { timeout: 15_000 }),
    ahora: () => new Date(inicio + pasado),
    esperar: async (ms: number) => {
      pasado += ms;
      await alEsperar((vueltas += 1));
    },
  };
  const correr = (aunqueXNoResponda = false) => darDeBajaCliente({ clienteId: A.id, aunqueXNoResponda }, deps);
  return { correr, deps, avisos, pasado: () => pasado, vueltas: () => vueltas };
}

export const detallesDe = async (arranque: PrismaClient, accion: string): Promise<Array<Record<string, unknown>>> => {
  const filas = await arranque.$queryRawUnsafe<Array<{ detalle: Record<string, unknown> }>>(
    `SELECT detalle FROM auditoria WHERE cliente_id = '${A.id}' AND accion = '${accion}' ORDER BY en`,
  );
  return filas.map((f) => f.detalle);
};

/** Cuántas filas tiene el cliente en cada tabla que lleva `cliente_id`, según el catálogo: ninguna se queda fuera. */
export async function filasPorTabla(arranque: PrismaClient, clienteId: string): Promise<Record<string, number>> {
  const tablas = await arranque.$queryRawUnsafe<Array<{ tabla: string }>>(
    `SELECT c.relname::text AS tabla FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'cliente_id' AND NOT a.attisdropped
     WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') ORDER BY c.relname::text COLLATE "C"`,
  );
  const cuentas = await Promise.all(tablas.map(async ({ tabla }) => {
    const [fila] = await arranque.$queryRawUnsafe<Array<{ n: number }>>(
      `SELECT count(*)::int AS n FROM ${tabla} WHERE cliente_id = '${clienteId}'`,
    );
    return [tabla, fila!.n] as const;
  }));
  return Object.fromEntries(cuentas);
}
