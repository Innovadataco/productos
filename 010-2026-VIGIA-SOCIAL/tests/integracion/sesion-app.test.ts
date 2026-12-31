/**
 * La sesión de punta a punta, por las funciones de TypeScript y con los roles reales: abrir con `vs010_ingreso`, registrando una llave; validar,
 * elegir cliente, trabajar y cerrar con `vs010_app`. Las funciones de la base se prueban solas en sesion.test.ts; aquí,
 * que el código y la base se entienden. Datos inventados.
 */
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import type { Transaccion } from "@/db/con-cliente";
import { conSesion, SesionInvalida, SesionSinCliente } from "@/db/con-sesion";
import { completarRegistro } from "@/db/ingreso";
import { cerrarSesion, elegirCliente, EleccionRechazada, validarSesion } from "@/db/sesion";
import { escribirParametro } from "@/parametros/escribir";
import { huellaDeToken, nuevoToken, nuevoTokenConHuella } from "@/sesion/token";
import { registroPara, sembrarEnlace } from "./apoyo/acceso";
import { conectar } from "./apoyo/conexiones";
import { vaciarBase } from "./apoyo/limpieza";
import { sembrarSesion, sesionesDe } from "./apoyo/sesiones";

const uuidDe = (digito: string): string => [8, 4, 4, 4, 12].map((largo) => digito.repeat(largo)).join("-");
const CLIENTE = uuidDe("c");
const OTRO_CLIENTE = uuidDe("d");
const USUARIO = uuidDe("f");
const ADMIN = uuidDe("8");
const DURACION = { vidaMin: 60, inactividadMin: 10 };
const MS_POR_MINUTO = 60_000;

/** Sin atajos: se abre registrando una llave con un enlace vivo, por la conexión que se pase. */
async function abrirSesion(usuario: string, db: PrismaClient): Promise<{ token: string; venceEn: Date }> {
  const { huella: enlace } = await sembrarEnlace(migrador, { usuario });
  const { token, huella: sesion } = nuevoTokenConHuella();
  const { reto, retoVence, credencial, clavePublica, algoritmo, contador, identificador, rpId, sincronizable } = registroPara(enlace);
  const datos = { reto, retoVence, credencial, clavePublica, algoritmo, contador, identificador, rpId, sincronizable };
  const hecho = await completarRegistro({ ...datos, ...DURACION, enlace, sesion, equipo: "celular" }, db);
  if (hecho.estado !== "hecho") throw new Error(`no se abrió: ${JSON.stringify(hecho)}`);
  return { token, venceEn: hecho.valor };
}

let arranque: PrismaClient;
let migrador: PrismaClient;
let app: PrismaClient;
let ingreso: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  migrador = conectar("MIGRADOR");
  app = conectar("APP", 1);
  ingreso = conectar("INGRESO", 1);
});

beforeEach(async () => {
  await vaciarBase(arranque);
  for (const sentencia of [
    `INSERT INTO cliente (id, nombre) VALUES ('${CLIENTE}', 'Cliente Ficticio A'), ('${OTRO_CLIENTE}', 'Cliente Ficticio B')`,
    `INSERT INTO usuario (id, correo) VALUES ('${USUARIO}', 'uno@ejemplo.example'), ('${ADMIN}', 'admin@ejemplo.example')`,
    `INSERT INTO usuario_cliente (cliente_id, usuario_id, rol) VALUES ('${CLIENTE}', '${USUARIO}', 'ejecutivo')`,
    `INSERT INTO administrador_idc (usuario_id) VALUES ('${ADMIN}')`,
  ]) {
    await migrador.$executeRawUnsafe(sentencia);
  }
});

afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque, migrador, app, ingreso].map((db) => db?.$disconnect()));
});

/** Los clientes que se ven y quién dice la base que está trabajando. */
const loQueSeVe = async (tx: Transaccion) => ({
  clientes: (await tx.$queryRaw<Array<{ id: string }>>`SELECT id::text AS id FROM cliente ORDER BY id`).map((c) => c.id),
  usuario: (await tx.$queryRaw<Array<{ id: string }>>`SELECT vs010_usuario_actual()::text AS id`)[0]?.id,
});
const abierta = async (usuario: string) => (await abrirSesion(usuario, ingreso)).token;
const conElegido = async (usuario: string, cliente: string) =>
  (await elegirCliente(await abierta(usuario), cliente, app)).token;

describe("la sesión de punta a punta", () => {
  test("abrir, validar, elegir, trabajar y cerrar", async () => {
    const antes = Date.now();
    const { token, venceEn } = await abrirSesion(USUARIO, ingreso);
    expect(Math.abs(venceEn.getTime() - antes - DURACION.vidaMin * MS_POR_MINUTO)).toBeLessThan(MS_POR_MINUTO);
    await expect(validarSesion(token, app)).resolves.toEqual({ estado: "viva", usuarioId: USUARIO, clienteId: null, venceEn });
    await expect(conSesion(token, loQueSeVe, { base: app })).rejects.toBeInstanceOf(SesionSinCliente);

    const { token: elegido } = await elegirCliente(token, CLIENTE, app);
    expect(elegido).not.toBe(token);
    await expect(validarSesion(token, app)).resolves.toEqual({ estado: "invalida" });
    await expect(validarSesion(elegido, app)).resolves.toEqual({
      estado: "viva",
      usuarioId: USUARIO,
      clienteId: CLIENTE,
      venceEn,
    });
    await expect(conSesion(elegido, loQueSeVe, { base: app })).resolves.toEqual({ clientes: [CLIENTE], usuario: USUARIO });

    await expect(cerrarSesion(elegido, app)).resolves.toBe(true);
    await expect(cerrarSesion(elegido, app)).resolves.toBe(false);
    await expect(conSesion(elegido, loQueSeVe, { base: app })).rejects.toBeInstanceOf(SesionInvalida);
  });

  test("en la base queda la huella y nunca el token", async () => {
    const token = await abierta(USUARIO);
    const [fila] = await sesionesDe(arranque, USUARIO);
    expect(Buffer.from(fila!.huella)).toEqual(huellaDeToken(token));
    expect(Buffer.from(fila!.huella).toString("latin1")).not.toContain(token);
  });

  test("elegir un cliente ajeno se rechaza y la sesión sigue como estaba", async () => {
    const token = await abierta(USUARIO);
    await expect(elegirCliente(token, OTRO_CLIENTE, app)).rejects.toBeInstanceOf(EleccionRechazada);
    await expect(validarSesion(token, app)).resolves.toMatchObject({ estado: "viva", clienteId: null });
  });

  test("el administrador entra a un cliente del que no es miembro y queda la huella", async () => {
    const token = await conElegido(ADMIN, OTRO_CLIENTE);
    await expect(conSesion(token, loQueSeVe, { base: app })).resolves.toEqual({ clientes: [OTRO_CLIENTE], usuario: ADMIN });
    await expect(
      arranque.$queryRaw`SELECT cliente_id::text AS cliente, actor_id::text AS actor, accion FROM auditoria`,
    ).resolves.toEqual([{ cliente: OTRO_CLIENTE, actor: ADMIN, accion: "ENTRADA_ADMIN" }]);
  });

  test("la función recibe con quién trabaja, y con eso escribe un parámetro como su autor", async () => {
    const token = await conElegido(USUARIO, CLIENTE);

    const escrito = await conSesion(
      token,
      (tx, { usuarioId, clienteId }) =>
        escribirParametro(tx, {
          clienteId,
          autorId: usuarioId,
          clave: "intervalo_lectura_min",
          valor: 9,
          motivo: "ajuste inventado",
        }),
      { base: app },
    );

    expect(escrito).toEqual({ version: 1 });
    await expect(
      arranque.$queryRaw`SELECT cliente_id::text AS cliente, autor_id::text AS autor, version FROM parametro`,
    ).resolves.toEqual([{ cliente: CLIENTE, autor: USUARIO, version: 1 }]);
  });

  test("con una sola conexión, un pedido no deja nada fijado para el siguiente", async () => {
    await conSesion(await conElegido(USUARIO, CLIENTE), loQueSeVe, { base: app });
    await expect(app.$queryRaw`SELECT id FROM cliente`).resolves.toEqual([]);
  });
});

describe("una sesión que no sirve", () => {
  test("inactiva: se dice el motivo, sin usuario ni cliente, y no se trabaja con ella", async () => {
    const token = nuevoToken();
    await sembrarSesion(migrador, {
      usuario: USUARIO,
      huella: huellaDeToken(token)!,
      cliente: CLIENTE,
      creadaHace: 60,
      usoHace: 31,
    });
    await expect(validarSesion(token, app)).resolves.toEqual({ estado: "inactividad" });
    await expect(conSesion(token, loQueSeVe, { base: app })).rejects.toBeInstanceOf(SesionInvalida);
  });

  test("de un usuario de baja, inventada o con mala forma: exactamente lo mismo", async () => {
    const token = await conElegido(USUARIO, CLIENTE);
    await migrador.$executeRaw`UPDATE usuario SET estado = 'baja' WHERE id = ${USUARIO}::uuid`;
    for (const cual of [token, nuevoToken(), "mala forma"]) {
      await expect(validarSesion(cual, app)).resolves.toEqual({ estado: "invalida" });
      await expect(conSesion(cual, loQueSeVe, { base: app })).rejects.toBeInstanceOf(SesionInvalida);
    }
  });

  test("con el cliente de baja, la sesión sigue pero ya no hay con qué trabajar", async () => {
    const token = await conElegido(USUARIO, CLIENTE);
    await migrador.$executeRaw`UPDATE cliente SET estado = 'baja', baja_en = now() WHERE id = ${CLIENTE}::uuid`;
    await expect(validarSesion(token, app)).resolves.toMatchObject({ estado: "viva", clienteId: null });
    await expect(conSesion(token, loQueSeVe, { base: app })).rejects.toBeInstanceOf(SesionSinCliente);
  });
});

describe("cada función, solo con su rol", () => {
  test("la conexión de la app no abre sesiones, ni siquiera por el código", async () => {
    // Lo dice como fallo y no como rechazo: a la app le falta el permiso.
    await expect(abrirSesion(USUARIO, app)).rejects.toThrow(/no se abrió: \{"estado":"fallo"/);
    await expect(sesionesDe(arranque, USUARIO)).resolves.toEqual([]);
  });

  test("la del ingreso no valida, no elige y no cierra", async () => {
    const token = await abierta(USUARIO);
    await expect(validarSesion(token, ingreso)).rejects.toThrow(/42501|permission denied/i);
    await expect(elegirCliente(token, CLIENTE, ingreso)).rejects.toThrow(/42501|permission denied/i);
    await expect(cerrarSesion(token, ingreso)).rejects.toThrow(/42501|permission denied/i);
  });
});
