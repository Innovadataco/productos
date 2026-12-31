/** Restricciones, permisos y aislamiento de las tablas del análisis, con los roles reales. Datos inventados. */
import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  altaDe, altaDePersona, altaDeTotal, CLASIFICADA, PENDIENTE, POR_REVISAR, sembrarAnalisis, SIN_TEXTO, SIN_VINCULO,
  TABLAS_DE_ANALISIS, type Campos,
} from "./apoyo/analisis";
import { conectar } from "./apoyo/conexiones";
import { CLIENTE_A, CLIENTE_B, sembrarClientes, USUARIO } from "./apoyo/gasto";
import { vaciarBase } from "./apoyo/limpieza";
import { intentar, pasarARol, sinDejarRastro } from "./apoyo/transacciones";

let arranque: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
});
beforeEach(async () => {
  await sembrarClientes(arranque);
  for (const cliente of [CLIENTE_A, CLIENTE_B]) {
    await sembrarAnalisis(arranque, cliente);
    await arranque.$executeRawUnsafe(altaDeTotal(cliente));
    await arranque.$executeRawUnsafe(altaDePersona(cliente, USUARIO));
  }
});
afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await arranque?.$disconnect();
});

type Rol = "vs010_app" | "vs010_agente" | "vs010_ingreso" | "vs010_migrador";
const como = <T>(rol: Rol, revisar: (tx: Prisma.TransactionClient) => Promise<T>) =>
  sinDejarRastro(arranque, [], async (tx) => {
    await pasarARol(tx, rol, { cliente: CLIENTE_A, usuario: rol === "vs010_app" ? USUARIO : "" });
    return revisar(tx);
  });
const prueba = (rol: Rol, sentencia: string) => como(rol, (tx) => intentar(tx, sentencia));
/** Con el superusuario: solo hablan las restricciones. */
const alta = (campos: Campos) => sinDejarRastro(arranque, [], (tx) => intentar(tx, altaDe(CLIENTE_A, campos)));

describe("R9 · lo no analizado no lleva etiqueta", () => {
  test.each<[string, Campos]>([
    ["pendiente", PENDIENTE],
    ["pendiente con turno", { ...PENDIENTE, turno_id: randomUUID(), turno_vence_en: "2030-01-01T13:00:00Z" }],
    ["pendiente sin respuesta del modelo", { ...PENDIENTE, motivo: "modelo_no_responde" }],
    ["clasificada", CLASIFICADA],
    ["clasificada sin vínculo", { ...CLASIFICADA, ...SIN_VINCULO }],
    ["sin texto", SIN_TEXTO],
    ["por revisar", POR_REVISAR],
    ["vencida", { ...SIN_VINCULO, estado: "vencida" }],
  ])("admite una %s", async (_nombre, campos) => {
    expect(await alta(campos)).toEqual({ filas: 1, error: "" });
  });

  const etiquetas = ["postura", "tema", "gravedad", "modelo", "version_instrucciones"] as const;
  test.each(etiquetas)("rechaza una clasificada sin %s", async (columna) => {
    expect((await alta({ ...CLASIFICADA, [columna]: null })).error).toContain("analisis_mencion_etiquetas");
  });
  test.each(etiquetas)("rechaza %s en una pendiente, una por revisar, una sin texto o una vencida", async (columna) => {
    for (const base of [PENDIENTE, POR_REVISAR, SIN_TEXTO, { ...SIN_VINCULO, estado: "vencida" }]) {
      const r = await alta({ ...base, [columna]: CLASIFICADA[columna]! });
      expect(r.error).toContain("analisis_mencion_etiquetas");
    }
  });
  test("una pendiente no puede pasar por neutra", async () => {
    expect((await alta({ ...PENDIENTE, postura: "sin_postura" })).error).toContain("analisis_mencion_etiquetas");
  });

  test.each<[string, Campos, string]>([
    ["postura inventada", { ...CLASIFICADA, postura: "neutra" }, "postura_valida"],
    ["gravedad inventada", { ...CLASIFICADA, gravedad: "enorme" }, "gravedad_valida"],
    ["contexto inventado", { ...CLASIFICADA, contexto: "ajena" }, "contexto_valido"],
    ["tema de 41 letras", { ...CLASIFICADA, tema: "a".repeat(41) }, "tema_valido"],
    ["texto en el modelo", { ...CLASIFICADA, modelo: "un texto con espacios" }, "modelo_valido"],
    ["texto en la versión", { ...CLASIFICADA, version_instrucciones: "un texto" }, "version_valida"],
    ["estado inventado", { ...SIN_TEXTO, estado: "neutra" }, "estado_valido"],
    ["por revisar sin motivo", { ...POR_REVISAR, motivo: null }, "motivo_segun_estado"],
    ["motivo inventado", { ...POR_REVISAR, motivo: "algo que escribió un tercero" }, "motivo_segun_estado"],
    ["motivo de espera en una por revisar", { ...POR_REVISAR, motivo: "sin_saldo" }, "motivo_segun_estado"],
    ["tres fallos y pendiente", { ...PENDIENTE, fallos_propios: 3 }, "fallos_validos"],
    ["turno sin plazo", { ...PENDIENTE, turno_id: randomUUID() }, "analisis_mencion_turno"],
    ["turno en una cerrada", { ...SIN_TEXTO, turno_id: randomUUID(), turno_vence_en: "2030-01-01T13:00:00Z" }, "analisis_mencion_turno"],
    ["espera en una cerrada", { ...SIN_TEXTO, proximo_en: "2030-01-01T13:00:00Z" }, "analisis_mencion_espera"],
    ["cerrada sin hora", { ...SIN_TEXTO, cerrada_en: null }, "analisis_mencion_cierre"],
    ["pendiente sin publicación", { ...PENDIENTE, publicacion_id: null }, "analisis_mencion_vinculo"],
    ["vencida con publicación", { ...PENDIENTE, estado: "vencida", cerrada_en: "2030-01-04T13:00:00Z" }, "analisis_mencion_vinculo"],
  ])("rechaza %s", async (_nombre, campos, restriccion) => {
    expect((await alta(campos)).error).toContain(restriccion);
  });

  test("una publicación se analiza una sola vez por cliente", async () => {
    const publicacion_id = randomUUID();
    const r = await sinDejarRastro(arranque, altaDe(CLIENTE_A, { ...PENDIENTE, publicacion_id }), (tx) =>
      intentar(tx, altaDe(CLIENTE_A, { ...PENDIENTE, publicacion_id })),
    );
    expect(r.error).toMatch(/23505|unique/i);
  });
});

describe("sin vínculo no queda por dónde volver a la publicación", () => {
  test.each<[string, string | number]>([
    ["leida_en", "2030-01-01T12:00:00Z"],
    ["vence_en", "2030-01-01T12:00:00Z"],
    ["ultimo_intento_en", "2030-01-01T12:00:00Z"],
    ["fallos_propios", 1],
    ["creada_en", "2030-01-01T12:34:56.789Z"],
    ["creada_en", "2030-01-01T12:34:00Z"],
    ["cerrada_en", "2030-01-01T12:41:12Z"],
  ])("la base rechaza que conserve %s (%s)", async (columna, valor) => {
    const r = await alta({ ...CLASIFICADA, ...SIN_VINCULO, [columna]: valor });
    expect(r.error).toContain("analisis_mencion_vinculo");
  });
  test.each(["contexto", "duracion_ms"])("ni %s", async (columna) => {
    const r = await alta({ ...CLASIFICADA, ...SIN_VINCULO, [columna]: CLASIFICADA[columna]! });
    expect(r.error).toContain("analisis_mencion_detalle");
  });
});

describe("totales y persona: restricciones", () => {
  const total = (valores: string) =>
    sinDejarRastro(arranque, [], (tx) =>
      intentar(tx, `INSERT INTO analisis_total_dia (cliente_id, dia, estado, postura, tema, gravedad, cantidad)
        VALUES ('${CLIENTE_A}', '2029-10-01', ${valores})`),
    );
  test.each([
    ["una pendiente", "'pendiente', '', '', '', 1", "estado_valido"],
    ["una etiqueta en lo no clasificado", "'vencida', 'sin_postura', '', '', 1", "etiquetas"],
    ["una clasificada sin etiquetas", "'clasificada', '', '', '', 1", "etiquetas"],
    ["una cantidad en cero", "'vencida', '', '', '', 0", "cantidad_valida"],
  ])("rechaza %s", async (_nombre, valores, restriccion) => {
    expect((await total(valores)).error).toContain(`analisis_total_dia_${restriccion}`);
  });
  test("una sola persona por cliente", async () => {
    const r = await sinDejarRastro(arranque, [], (tx) => intentar(tx, altaDePersona(CLIENTE_A, USUARIO)));
    expect(r.error).toMatch(/23505|unique/i);
  });
});

describe("R10 · aislamiento entre dos clientes", () => {
  test.each(TABLAS_DE_ANALISIS)("en %s cada rol ve solo lo de su cliente", async (tabla) => {
    for (const rol of ["vs010_app", "vs010_agente"] as const) {
      if (rol === "vs010_app" && tabla === "analisis_total_dia") continue;
      const filas = await como(rol, (tx) =>
        tx.$queryRawUnsafe<Array<{ cliente: string }>>(`SELECT cliente_id::text AS cliente FROM ${tabla}`),
      );
      expect(filas).toEqual([{ cliente: CLIENTE_A }]);
    }
  });

  test("el agente no cambia, borra ni escribe lo del otro", async () => {
    const ajena = `cliente_id = '${CLIENTE_B}'`;
    expect(await prueba("vs010_agente", `UPDATE analisis_mencion SET motivo = 'sin_saldo' WHERE ${ajena}`)).toEqual({ filas: 0, error: "" });
    expect(await prueba("vs010_agente", `DELETE FROM analisis_mencion WHERE ${ajena}`)).toEqual({ filas: 0, error: "" });
    expect(await prueba("vs010_agente", `UPDATE analisis_total_dia SET cantidad = 9 WHERE ${ajena}`)).toEqual({ filas: 0, error: "" });
    const encolar = `INSERT INTO analisis_mencion (cliente_id, publicacion_id, creada_en, leida_en, vence_en)
      VALUES ('${CLIENTE_B}', '${randomUUID()}', now(), now(), now() + interval '1 day')`;
    expect((await prueba("vs010_agente", encolar)).error).toMatch(/row-level security/);
    expect((await prueba("vs010_agente", altaDeTotal(CLIENTE_B))).error).toMatch(/row-level security/);
  });

  test("y sí con lo suyo", async () => {
    const encolar = `INSERT INTO analisis_mencion (cliente_id, publicacion_id, creada_en, leida_en, vence_en)
      VALUES ('${CLIENTE_A}', '${randomUUID()}', now(), now(), now() + interval '1 day')`;
    expect(await prueba("vs010_agente", encolar)).toEqual({ filas: 1, error: "" });
    expect(await prueba("vs010_agente", "UPDATE analisis_mencion SET motivo = 'sin_saldo'")).toEqual({ filas: 1, error: "" });
    expect(await prueba("vs010_agente", "DELETE FROM analisis_mencion")).toEqual({ filas: 1, error: "" });
  });

  test("una fila no se puede pasar a otro cliente ni nacer ya clasificada", async () => {
    expect((await prueba("vs010_agente", `UPDATE analisis_mencion SET cliente_id = '${CLIENTE_B}'`)).error).toMatch(/permission denied/);
    expect((await prueba("vs010_agente", altaDe(CLIENTE_A, CLASIFICADA))).error).toMatch(/permission denied/);
  });

  test("la web deja de ver lo vencido aunque nadie lo haya cortado; el agente sí, para cortarlo", async () => {
    await arranque.$executeRawUnsafe(altaDe(CLIENTE_A, {
      ...CLASIFICADA, creada_en: "2020-01-01T12:34:56Z", leida_en: "2020-01-01T12:40:00Z", vence_en: "2020-01-04T12:40:00Z",
    }));
    await arranque.$executeRawUnsafe(altaDe(CLIENTE_A, { ...CLASIFICADA, ...SIN_VINCULO }));
    const cuantas = (rol: Rol) =>
      como(rol, (tx) => tx.$queryRawUnsafe("SELECT count(*)::int AS n FROM analisis_mencion"));
    expect(await cuantas("vs010_app")).toEqual([{ n: 2 }]);
    expect(await cuantas("vs010_agente")).toEqual([{ n: 3 }]);
  });

  test("la web no escribe, ni ve turnos, fallos, totales o el sobre de la persona", async () => {
    for (const sentencia of [
      "UPDATE analisis_mencion SET motivo = NULL",
      "DELETE FROM analisis_mencion",
      altaDe(CLIENTE_A, PENDIENTE),
      "SELECT turno_id FROM analisis_mencion",
      "SELECT fallos_propios FROM analisis_mencion",
      "SELECT modelo FROM analisis_mencion",
      "SELECT cantidad FROM analisis_total_dia",
      "SELECT sobre FROM persona_vigilada",
      "DELETE FROM persona_vigilada",
    ]) {
      expect((await prueba("vs010_app", sentencia)).error, sentencia).toMatch(/permission denied/);
    }
  });

  test("el agente lee la persona y no la toca; el ingreso no llega a nada", async () => {
    expect((await prueba("vs010_agente", "DELETE FROM persona_vigilada")).error).toMatch(/permission denied/);
    expect((await prueba("vs010_agente", altaDePersona(CLIENTE_A, USUARIO))).error).toMatch(/permission denied/);
    for (const tabla of TABLAS_DE_ANALISIS) {
      expect((await prueba("vs010_ingreso", `SELECT 1 FROM ${tabla}`)).error).toMatch(/permission denied/);
    }
  });
});
