/**
 * Dos clientes, dos personas en cada uno, una que además está en los dos y un administrador de IDC que no es miembro de
 * ninguno. Datos inventados.
 */
import { randomBytes } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { type DepsDeCodigos, emitirCodigos, evaluarIntentos } from "@/agente/aviso-destino/codigos";
import { cerrarDespedida, despedidasDe } from "@/agente/aviso-destino/despedidas";
import { destinosDe } from "@/agente/aviso-destino/destinos";
import { apagarAvisos, escribirCodigo, estadoDeAviso, pedirCodigo } from "@/avisos/web";
import { generarLlaveCliente } from "@/cifrado/llave-cliente";
import { conClienteDeAgente, type Transaccion } from "@/db/con-cliente";
import { numeroDePrueba, REGLA_DE_PRUEBA } from "../../apoyo/numeros";
import { conectar } from "./conexiones";
import { CLIENTES, sembrarConexion } from "./conexion-x";
import { vaciarBase } from "./limpieza";
import { pasarARol, sinDejarRastro } from "./transacciones";
import { conCliente } from "./web";

export const [A, B] = CLIENTES;
/** La persona que está en los dos clientes. */
export const DOBLE = A.usuarios[0];
export const OTRA = A.usuarios[1];
export const AJENA = B.usuarios[0];
export const ADMIN = "00000000-0000-4000-8000-0000000000ad";

export const llavero = { activa: "v1", claves: new Map([["v1", randomBytes(32)]]), tandas: new Map<string, number>() };

export const SOBRE = `'{"v":1,"kid":"v1","iv":"aXY=","tag":"dGFn","ct":"x"}'::jsonb`;
export const HUELLA = (letra: string): string => `decode(repeat('${letra.repeat(2)}', 32), 'hex')`;
export const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export async function sembrarAvisos(arranque: PrismaClient): Promise<void> {
  await sembrarConexion(arranque);
  await arranque.$executeRawUnsafe(
    `INSERT INTO usuario_cliente (cliente_id, usuario_id, rol) VALUES ('${B.id}', '${DOBLE}', 'ejecutivo')`,
  );
  await arranque.$executeRawUnsafe(`INSERT INTO usuario (id, correo) VALUES ('${ADMIN}', 'admin@ejemplo.example')`);
  await arranque.$executeRawUnsafe(`INSERT INTO administrador_idc (usuario_id) VALUES ('${ADMIN}')`);
  for (const c of CLIENTES) {
    const { sobre, kidMaestra } = generarLlaveCliente(c.id, 1, llavero);
    await arranque.$executeRaw`INSERT INTO llave_cliente (cliente_id, version, sobre, kid_maestra)
      VALUES (${c.id}::uuid, 1, ${JSON.stringify(sobre)}::jsonb, ${kidMaestra})`;
  }
}

export interface Quien {
  readonly cliente: string;
  readonly usuario: string;
}

export const DOBLE_EN_A: Quien = { cliente: A.id, usuario: DOBLE };

/** Siembra sin disparadores, pasa al rol pedido y revisa; todo se deshace. */
export function comoRol<T>(
  arranque: PrismaClient,
  rol: "vs010_app" | "vs010_agente" | "vs010_migrador" | null,
  quien: Quien,
  sembrar: string[],
  revisar: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  const antes = ["SET LOCAL session_replication_role = replica", ...sembrar, "SET LOCAL session_replication_role = origin"];
  return sinDejarRastro(arranque, antes, async (tx) => {
    if (rol) await pasarARol(tx, rol, quien);
    return revisar(tx);
  });
}

/** Una fila completa de cada tabla para una persona de un cliente (para sembrar sin disparadores). */
export function filasDe({ cliente, usuario }: Quien, n: number): string[] {
  const [aceptacion, solicitud] = [uuid(100 + n), uuid(200 + n)];
  const dueno = `'${cliente}', '${usuario}'`;
  return [
    `INSERT INTO aviso_aceptacion (id, cliente_id, usuario_id, texto_version, texto, aceptada_en)
      VALUES ('${aceptacion}', ${dueno}, 1, 'texto', now())`,
    `INSERT INTO aviso_solicitud (id, cliente_id, usuario_id, aceptacion_id, numero_sobre, llave_version, ultimos,
      numero_huella, codigo_huella, estado, restantes, pedida_en, emitida_en, vence_en, numero_desde)
      VALUES ('${solicitud}', ${dueno}, '${aceptacion}', ${SOBRE}, 1, '12', ${HUELLA("a")}, ${HUELLA("b")}, 'enviada',
      5, now(), now(), now() + interval '10 minutes', now())`,
    `INSERT INTO aviso_intento (id, cliente_id, usuario_id, solicitud_id, codigo_huella, escrito_en)
      VALUES ('${uuid(300 + n)}', ${dueno}, '${solicitud}', ${HUELLA("c")}, now())`,
    `INSERT INTO aviso_destino (cliente_id, usuario_id, numero_sobre, llave_version, ultimos, numero_huella,
      aceptacion_id, confirmado_en) VALUES (${dueno}, ${SOBRE}, 1, '12', ${HUELLA("a")}, '${aceptacion}', now())`,
    `INSERT INTO aviso_despedida (id, cliente_id, usuario_id, numero_sobre, llave_version, numero_huella, creada_en,
      vence_en) VALUES ('${uuid(400 + n)}', ${dueno}, ${SOBRE}, 1, ${HUELLA("d")}, now(), now() + interval '24 hours')`,
  ];
}

// --- El camino real: la web con su sesión y el agente con sus funciones. ---

export const llaveDeNumero = randomBytes(32);

export interface Roles {
  readonly arranque: PrismaClient;
  readonly app: PrismaClient;
  readonly agente: PrismaClient;
}

export const conectarRoles = (): Roles => ({
  arranque: conectar("ARRANQUE"),
  app: conectar("APP", 4),
  agente: conectar("AGENTE", 4),
});

export async function soltarRoles(roles: Roles | undefined): Promise<void> {
  if (!roles) return;
  await vaciarBase(roles.arranque);
  await Promise.all([roles.arranque, roles.app, roles.agente].map((db) => db.$disconnect()));
}

const TABLAS_DE_AVISOS = ["intento", "solicitud", "destino", "despedida", "aceptacion", "tope"].map((t) => `aviso_${t}`);

/** Sin disparadores: para dejar la base como solo la dejan el tiempo u otro camino. */
export async function forzar(arranque: PrismaClient, ...sentencias: string[]): Promise<void> {
  await arranque.$transaction([
    arranque.$executeRawUnsafe("SET LOCAL session_replication_role = replica"),
    ...sentencias.map((s) => arranque.$executeRawUnsafe(s)),
  ]);
}

/** Entre pruebas: solo lo de avisos y su huella en la cuenta. */
export const vaciarAvisos = (arranque: PrismaClient): Promise<void> =>
  forzar(arranque, ...TABLAS_DE_AVISOS.map((t) => `DELETE FROM ${t}`), "DELETE FROM auditoria_cuenta", "DELETE FROM auditoria");

export const consultar = <T = Record<string, unknown>>(arranque: PrismaClient, sql: string): Promise<T[]> =>
  arranque.$queryRawUnsafe<T[]>(sql);

export async function contar(arranque: PrismaClient, tabla: string, donde = "true"): Promise<number> {
  const [fila] = await consultar<{ n: number }>(arranque, `SELECT count(*)::int AS n FROM ${tabla} WHERE ${donde}`);
  return fila!.n;
}

export const comoPersona = <T>(roles: Roles, quien: Quien, fn: (tx: Transaccion) => Promise<T>): Promise<T> =>
  conCliente(quien.cliente, quien.usuario, fn, roles.app);

export const comoAgente = <T>(roles: Roles, cliente: string, fn: (tx: Transaccion) => Promise<T>): Promise<T> =>
  conClienteDeAgente(cliente, fn, roles.agente);

export const contexto = ({ cliente, usuario }: Quien) => ({ clienteId: cliente, usuarioId: usuario });

/** `n` es el número de prueba; nulo, «pedir otro código». */
export const pedir = (roles: Roles, quien: Quien, n: number | null): Promise<string> =>
  comoPersona(roles, quien, (tx) =>
    pedirCodigo(tx, contexto(quien), llavero, n === null ? null : numeroDePrueba(n), REGLA_DE_PRUEBA),
  );

export const emitir = (roles: Roles, cliente: string, cambios: Partial<DepsDeCodigos> = {}) =>
  emitirCodigos({ clienteId: cliente, llavero, llaveDeNumero, regla: REGLA_DE_PRUEBA, db: roles.agente, ...cambios });

export const escribir = (roles: Roles, quien: Quien, solicitud: string, codigo: string) =>
  comoPersona(roles, quien, (tx) => escribirCodigo(tx, contexto(quien), llavero, solicitud, codigo));

export const evaluar = (roles: Roles, cliente: string) => comoAgente(roles, cliente, evaluarIntentos);

export const estado = (roles: Roles, quien: Quien) => comoPersona(roles, quien, estadoDeAviso);

export const apagar = (roles: Roles, quien: Quien) => comoPersona(roles, quien, apagarAvisos);

export const destinos = (roles: Roles, cliente: string) =>
  comoAgente(roles, cliente, (tx) => destinosDe(tx, cliente, llavero, { entorno: {} }));

export const despedidas = (roles: Roles, cliente: string) =>
  comoAgente(roles, cliente, async (tx) => (await despedidasDe(tx, cliente, llavero)).despedidas);

export const cerrar = (roles: Roles, cliente: string, id: string) =>
  comoAgente(roles, cliente, (tx) => cerrarDespedida(tx, id));

/**
 * El reloj de la base de pruebas puede retroceder unos milisegundos, y lo escrito antes de emitir no vale. Esperar no
 * basta, porque puede saltar después: se emite un segundo antes.
 */
export const emitidaAntes = (roles: Roles, solicitud: string) =>
  roles.arranque.$executeRaw`UPDATE aviso_solicitud
    SET emitida_en = emitida_en - interval '1 second', vence_en = vence_en - interval '1 second'
    WHERE id = ${solicitud}::uuid AND emitida_en IS NOT NULL`;

/** Pide y emite: devuelve la solicitud y el código que saldría (nulo si fue un señuelo). */
export async function pedirYEmitir(roles: Roles, quien: Quien, n: number | null) {
  const solicitud = await pedir(roles, quien, n);
  const enviados = await emitir(roles, quien.cliente);
  await emitidaAntes(roles, solicitud);
  return { solicitud, codigo: enviados.find((e) => e.solicitudId === solicitud)?.codigo ?? null };
}

export async function confirmar(roles: Roles, quien: Quien, n: number | null): Promise<void> {
  const { solicitud, codigo } = await pedirYEmitir(roles, quien, n);
  if (codigo === null) throw new Error("No salió el código.");
  await escribir(roles, quien, solicitud, codigo);
  // Que se vea cuál de las dos pasó: se saltó por algo tomado, o se evaluó y no valió.
  if ((await evaluar(roles, quien.cliente)) === 0) throw new Error("El intento se saltó sin evaluar.");
  const [fila] = await consultar(roles.arranque, `SELECT s.estado, (i.escrito_en - s.emitida_en)::text AS tras_emitir
    FROM aviso_solicitud s JOIN aviso_intento i ON i.solicitud_id = s.id WHERE s.id = '${solicitud}'`);
  if (fila?.estado !== "confirmada") throw new Error(`Se evaluó y no se confirmó: ${JSON.stringify(fila)}`);
}

/** Uno que seguro no es `codigo`. */
export const otroCodigo = (codigo: string | null): string =>
  String((Number(codigo ?? "0") + 1) % 1_000_000).padStart(6, "0");

/**
 * Deja `primero` con su transacción abierta, lanza `segundo`, mira si espera y suelta. Así se ve quién bloquea a quién.
 */
export async function cruzar(
  primero: (sostener: () => Promise<void>) => Promise<unknown>,
  segundo: () => Promise<unknown>,
): Promise<boolean> {
  let soltar!: () => void;
  let dentro!: () => void;
  const suelto = new Promise<void>((r) => (soltar = r));
  const tomado = new Promise<void>((r) => (dentro = r));
  const uno = primero(async () => {
    dentro();
    await suelto;
  });
  // Si el primero falla antes de tomar nada, que se vea su error y no un plazo vencido.
  await Promise.race([tomado, uno]);
  let listo = false;
  const dos = segundo().then(() => (listo = true));
  await new Promise((r) => setTimeout(r, 300));
  const espero = !listo;
  soltar();
  await Promise.all([uno, dos]);
  return espero;
}
