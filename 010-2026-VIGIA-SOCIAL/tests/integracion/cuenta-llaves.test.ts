/**
 * `cuenta:llaves` y `cuenta:revocar-llaves` contra la base real, quién no puede hacer lo que hacen los comandos y que
 * `cuenta:alta-admin` repetido no quite llaves. Datos inventados.
 */
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { AVISO_DE_ASCENSO } from "@/comandos/despacho";
import { auditoriaDeCuenta, entrar, entradaCon, purgar, revocar, sembrarEnlace, sembrarLlave } from "./apoyo/acceso";
import { conectar, urlDe } from "./apoyo/conexiones";
import {
  comando,
  cuantas,
  foto,
  llaveConSesion,
  NADA_VIVO,
  NADIE,
  OPERADORA,
  PERSONA,
  proceso,
  sembrarCuentas,
  sobre,
  vivo,
} from "./apoyo/cuentas";
import { vaciarBase } from "./apoyo/limpieza";
import { validar } from "./apoyo/sesiones";

const SIN_CUENTA = "No hay una cuenta con ese correo: no se cambió nada.\n";
const LLAVE_AJENA = "Esa llave no corresponde a ese correo: no se cambió nada.";
const INEXISTENTE = "11111111-1111-1111-1111-111111111111";

let arranque: PrismaClient;
let migrador: PrismaClient;
let ingreso: PrismaClient;
let app: PrismaClient;
let agente: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  migrador = conectar("MIGRADOR");
  ingreso = conectar("INGRESO", 1);
  app = conectar("APP", 1);
  agente = conectar("AGENTE", 1);
});

beforeEach(async () => {
  await vaciarBase(arranque);
  await sembrarCuentas(migrador);
});

afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque, migrador, ingreso, app, agente].map((db) => db?.$disconnect()));
});

describe("cuenta:revocar-llaves", () => {
  test("la llave revocada no entra y su sesión no pasa la siguiente validación", async () => {
    const llave = await llaveConSesion(migrador, ingreso);
    await sembrarEnlace(migrador, { usuario: PERSONA.id });
    expect(await validar(app, llave.sesion)).toHaveLength(1);

    const { resultado } = await comando(sobre("revocar-llaves", PERSONA.correo, "--todas"));

    expect(resultado).toEqual({ llaves: 1, enlaces: 1, sesiones: 1 });
    expect(await validar(app, llave.sesion)).toEqual([]);
    expect(await vivo(arranque)).toEqual(NADA_VIVO);
    await expect(entrar(ingreso, entradaCon(llave.credencial))).rejects.toThrow(/V1001/);
    const lineas = (await auditoriaDeCuenta(arranque)).filter((a) => a.actor === OPERADORA.id);
    expect(lineas.map((a) => a.accion).sort()).toEqual(["LLAVES_REVOCADAS", "SESIONES_CERRADAS_POR_REVOCACION"]);
  });

  test("con --llave quedan vivas la otra llave y su sesión", async () => {
    const una = await llaveConSesion(migrador, ingreso);
    const otra = await llaveConSesion(migrador, ingreso);

    const { resultado } = await comando(sobre("revocar-llaves", PERSONA.correo, "--llave", una.id));

    expect(resultado).toEqual({ llaves: 1, enlaces: 0, sesiones: 1 });
    expect(await validar(app, una.sesion)).toEqual([]);
    expect(await validar(app, otra.sesion)).toHaveLength(1);
    await expect(entrar(ingreso, entradaCon(una.credencial))).rejects.toThrow(/V1001/);
    await expect(entrar(ingreso, entradaCon(otra.credencial))).resolves.toBeInstanceOf(Date);
  });

  test("una llave ajena o que no existe: su mensaje y nada cambia", async () => {
    await llaveConSesion(migrador, ingreso);
    const ajena = await sembrarLlave(migrador, { usuario: OPERADORA.id });
    const antes = await foto(arranque);
    for (const id of [ajena.id, INEXISTENTE]) {
      await expect(comando(sobre("revocar-llaves", PERSONA.correo, "--llave", id))).rejects.toThrow(LLAVE_AJENA);
    }
    expect(await foto(arranque)).toBe(antes);
  });

  test("repetirlo da ceros y no agrega auditoría", async () => {
    await llaveConSesion(migrador, ingreso);
    await comando(sobre("revocar-llaves", PERSONA.correo, "--todas"));
    const antes = await foto(arranque);
    const { resultado } = await comando(sobre("revocar-llaves", PERSONA.correo, "--todas"));
    expect(resultado).toEqual({ llaves: 0, enlaces: 0, sesiones: 0 });
    expect(await foto(arranque)).toBe(antes);
  });
});

describe("con un enlace nuevo después de revocarlo todo", () => {
  test("repetir la revocación lo cierra y lo audita", async () => {
    await llaveConSesion(migrador, ingreso);
    await comando(sobre("revocar-llaves", PERSONA.correo, "--todas"));
    await sembrarEnlace(migrador, { usuario: PERSONA.id });
    const antes = (await auditoriaDeCuenta(arranque)).length;

    const { resultado } = await comando(sobre("revocar-llaves", PERSONA.correo, "--todas"));

    expect(resultado).toEqual({ llaves: 0, enlaces: 1, sesiones: 0 });
    const lineas = await auditoriaDeCuenta(arranque);
    expect(lineas).toHaveLength(antes + 1);
    expect(lineas.at(-1)).toMatchObject({ usuario: PERSONA.id, actor: OPERADORA.id, accion: "LLAVES_REVOCADAS" });
  });
});

describe("un correo desconocido frente a una cuenta sin nada", () => {
  test.each([
    ["llaves", []],
    ["revocar-llaves", ["--todas"]],
    ["revocar-llaves", ["--llave", INEXISTENTE]],
  ])("%s %j con un correo desconocido: mensaje, código 1 y nada cambia", async (orden, resto) => {
    await llaveConSesion(migrador, ingreso);
    const antes = await foto(arranque);
    expect(proceso(sobre(orden, NADIE, ...resto))).toEqual({ codigo: 1, salida: "", error: SIN_CUENTA });
    expect(await foto(arranque)).toBe(antes);
  });

  test("la cuenta existe y no tiene nada: lista vacía o ceros, y código 0", () => {
    expect(proceso(sobre("llaves", PERSONA.correo))).toEqual({ codigo: 0, salida: "[]\n", error: "" });
    expect(proceso(sobre("revocar-llaves", PERSONA.correo, "--todas"))).toEqual({
      codigo: 0,
      salida: `${JSON.stringify({ llaves: 0, enlaces: 0, sesiones: 0 })}\n`,
      error: "",
    });
  });
});

describe("cuenta:llaves", () => {
  test("muestra cada llave sin columnas sensibles y no cambia nada", async () => {
    const viva = await llaveConSesion(migrador, ingreso);
    const vieja = await sembrarLlave(migrador, { usuario: PERSONA.id, revocada: true });
    const antes = await foto(arranque);

    const { resultado, salida } = await comando(sobre("llaves", PERSONA.correo));
    const repetida = await comando(sobre("llaves", PERSONA.correo));

    const filas = resultado as Array<Record<string, unknown>>;
    expect(filas.map((f) => f.id)).toEqual([viva.id, vieja.id]);
    for (const fila of filas) {
      expect(Object.keys(fila).sort()).toEqual(["creada", "equipo", "id", "revocada", "sincronizable", "ultimoUso"]);
    }
    for (const secreto of [viva.credencial, viva.clavePublica, viva.identificador]) {
      for (const forma of ["hex", "base64", "base64url"] as const) expect(salida).not.toContain(secreto.toString(forma));
    }
    expect(salida).not.toContain(PERSONA.correo);
    expect(repetida.salida).toBe(salida);
    expect(await foto(arranque)).toBe(antes);
  });
});

describe("cuenta:alta-admin", () => {
  const alta = () => comando(sobre("alta-admin", PERSONA.correo));

  test("al ascender dice cuántas revocó; repetido sobre quien ya es administrador no quita llaves", async () => {
    await llaveConSesion(migrador, ingreso);
    const ascenso = await alta();
    expect(ascenso.resultado).toEqual({ usuarioId: PERSONA.id, llavesRevocadas: 1 });
    expect(ascenso.avisos).toBe(`${AVISO_DE_ASCENSO}\n`);

    const nueva = await llaveConSesion(migrador, ingreso);
    const antes = await foto(arranque);
    const repetido = await alta();

    expect([repetido.resultado, repetido.avisos]).toEqual([{ usuarioId: PERSONA.id }, ""]);
    expect(await foto(arranque)).toBe(antes);
    expect(await validar(app, nueva.sesion)).toHaveLength(1);
  });
});

describe("los roles de servicio no hacen lo de los comandos", () => {
  const SIN_PERMISO = /permission denied/;

  test.each([
    ["vs010_app", () => app],
    ["vs010_agente", () => agente],
    ["vs010_ingreso", () => ingreso],
  ])("%s no revoca ni cambia usuario.estado", async (_rol, db) => {
    const { id } = await llaveConSesion(migrador, ingreso);
    const antes = await foto(arranque);
    await expect(revocar(db(), PERSONA.id, null, OPERADORA.id)).rejects.toThrow(SIN_PERMISO);
    await expect(revocar(db(), PERSONA.id, id, OPERADORA.id)).rejects.toThrow(SIN_PERMISO);
    await expect(
      db().$executeRawUnsafe(`UPDATE usuario SET estado = 'baja' WHERE id = '${PERSONA.id}'`),
    ).rejects.toThrow(SIN_PERMISO);
    expect(await foto(arranque)).toBe(antes);
  });

  // El ingreso purga por diseño: la web limpia lo vencido.
  test("la app y el agente no purgan; el ingreso sí", async () => {
    await expect(purgar(app)).rejects.toThrow(SIN_PERMISO);
    await expect(purgar(agente)).rejects.toThrow(SIN_PERMISO);
    await expect(purgar(ingreso)).resolves.toBe(0);
  });

  test.each(["APP", "AGENTE", "INGRESO"] as const)("un comando conectado como %s no cambia nada", async (rol) => {
    await llaveConSesion(migrador, ingreso);
    const antes = await foto(arranque);
    const r = proceso(sobre("revocar-llaves", PERSONA.correo, "--todas"), { VIGIA_URL_MIGRADOR: urlDe(rol) });
    expect([r.codigo, r.salida]).toEqual([1, ""]);
    expect(await foto(arranque)).toBe(antes);
    expect(await cuantas(arranque, "llave_acceso WHERE revocada_en IS NULL")).toBe(1);
  });
});
