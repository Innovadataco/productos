/**
 * Las tablas del acceso con llave (migraciones 0015 a 0018): sus restricciones, lo que sus disparadores no dejan
 * cambiar, la lista cerrada de motivos y que ningún rol de servicio las toca. Datos inventados.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import type { Motivo } from "@/acceso/fallos";
import { bytesAlAzar, sembrarEnlace, sembrarLlave, type SiembraDeEnlace, type SiembraDeLlave } from "./apoyo/acceso";
import { conectar } from "./apoyo/conexiones";
import { vaciarBase } from "./apoyo/limpieza";
import { sembrarSesion } from "./apoyo/sesiones";
import { intentar, sinDejarRastro } from "./apoyo/transacciones";

const uuidDe = (digito: string): string => [8, 4, 4, 4, 12].map((largo) => digito.repeat(largo)).join("-");
const USUARIO = uuidDe("f");
const OTRO = uuidDe("9");

let arranque: PrismaClient;
let migrador: PrismaClient;
let app: PrismaClient;
let agente: PrismaClient;
let ingreso: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  migrador = conectar("MIGRADOR");
  app = conectar("APP", 1);
  agente = conectar("AGENTE", 1);
  ingreso = conectar("INGRESO", 1);
});

beforeEach(async () => {
  await vaciarBase(arranque);
  await migrador.$executeRawUnsafe(
    `INSERT INTO usuario (id, correo) VALUES ('${USUARIO}', 'uno@ejemplo.example'), ('${OTRO}', 'otro@ejemplo.example')`,
  );
});

afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque, migrador, app, agente, ingreso].map((db) => db?.$disconnect()));
});

const llave = (cambios: Partial<SiembraDeLlave> = {}) => sembrarLlave(migrador, { usuario: USUARIO, ...cambios });
const enlace = (cambios: Partial<SiembraDeEnlace> = {}) => sembrarEnlace(migrador, { usuario: USUARIO, ...cambios });
/** El error de una sentencia como superusuario, que se deshace: ni él pasa los CHECK ni los disparadores. */
const error = (sentencia: string, antes: string[] = []) =>
  sinDejarRastro(arranque, antes, async (tx) => (await intentar(tx, sentencia)).error);

describe("llave_acceso", () => {
  test.each([
    ["una credencial vacía", { credencial: Buffer.alloc(0) }, "llave_acceso_credencial_largo"],
    ["una credencial de 1024 bytes", { credencial: bytesAlAzar(1024) }, "llave_acceso_credencial_largo"],
    ["una clave pública vacía", { clavePublica: Buffer.alloc(0) }, "llave_acceso_clave_publica_presente"],
    ["un algoritmo fuera de la lista", { algoritmo: -35 }, "llave_acceso_algoritmo_lista"],
    ["un contador negativo", { contador: -1 }, "llave_acceso_contador_positivo"],
    ["un contador mayor que el de WebAuthn", { contador: 4_294_967_296 }, "llave_acceso_contador_tope"],
    ["un identificador de 31 bytes", { identificador: bytesAlAzar(31) }, "llave_acceso_identificador_32"],
    ["un rp_id vacío", { rpId: "" }, "llave_acceso_rp_id_presente"],
    ["otro equipo", { equipo: "tableta" }, "llave_acceso_equipo_lista"],
  ])("con %s no entra", async (_caso, cambios, restriccion) => {
    await expect(llave(cambios)).rejects.toThrow(restriccion);
  });

  test("entran los bordes y los tres algoritmos, y una credencial no se repite", async () => {
    await llave({ credencial: bytesAlAzar(1), algoritmo: -8, contador: 4_294_967_295 });
    await llave({ credencial: bytesAlAzar(1023), algoritmo: -257, equipo: "computador" });
    const { credencial } = await llave({ algoritmo: -7 });
    await expect(llave({ credencial })).rejects.toThrow(/23505|already exists/);
  });

  test.each([
    "id = gen_random_uuid()",
    `usuario_id = '${OTRO}'`,
    "credencial = '\\x01'",
    "clave_publica = '\\x01'",
    "algoritmo = -8",
    "identificador = decode(repeat('ab', 32), 'hex')",
    "rp_id = 'otra.example'",
    "equipo = 'computador'",
    "sincronizable = true",
    "creada_en = creada_en + interval '1 minute'",
    "contador = contador - 1",
  ])("no cambia: %s", async (cambio) => {
    await llave({ contador: 5 });
    expect(await error(`UPDATE llave_acceso SET ${cambio}`)).toMatch(/una llave no se cambia/);
  });

  test.each(["revocada_en = NULL", "revocada_en = revocada_en + interval '1 minute'"])(
    "una revocada no revive ni cambia su hora: %s",
    async (cambio) => {
      await llave({ revocada: true });
      expect(await error(`UPDATE llave_acceso SET ${cambio}`)).toMatch(/una llave no se cambia/);
    },
  );

  test("lo que sí cambia: el contador hacia arriba, el último uso y la revocación", async () => {
    await llave({ contador: 5 });
    expect(await error("UPDATE llave_acceso SET contador = 6, ultimo_uso = now(), revocada_en = now()")).toBe("");
  });
});

describe("enlace_acceso", () => {
  test.each([
    ["31 minutos de vida", { dura: 31 }, "enlace_acceso_vida_tope"],
    ["vida cero", { dura: 0 }, "enlace_acceso_vida_positiva"],
    ["una huella de 31 bytes", { huella: bytesAlAzar(31) }, "enlace_acceso_huella_32"],
  ])("con %s no entra", async (_caso, cambios, restriccion) => {
    await expect(enlace(cambios)).rejects.toThrow(restriccion);
  });

  test("un solo enlace abierto por usuario; los cerrados no cuentan", async () => {
    await enlace({ cierre: "usado" });
    await enlace({ cierre: "revocado" });
    await enlace();
    await expect(enlace({ cierre: "reemplazado" })).resolves.toBeDefined();
    await expect(enlace()).rejects.toThrow(/23505|already exists/);
    await expect(sembrarEnlace(migrador, { usuario: OTRO })).resolves.toBeDefined();
  });

  test.each([
    ["un cierre fuera de la lista", "cerrado_en = now(), cierre = 'otro'", "enlace_acceso_cierre_lista"],
    ["hora de cierre sin motivo", "cerrado_en = now()", "enlace_acceso_cierre_completo"],
    ["motivo sin hora de cierre", "cierre = 'usado'", "enlace_acceso_cierre_completo"],
  ])("con %s no queda", async (_caso, cambio, restriccion) => {
    await enlace();
    expect(await error(`UPDATE enlace_acceso SET ${cambio}`)).toMatch(restriccion);
  });

  test.each([
    "id = gen_random_uuid()",
    `usuario_id = '${OTRO}'`,
    "huella = decode(repeat('ab', 32), 'hex')",
    "creado_en = creado_en + interval '1 second'",
    "vence_en = vence_en - interval '1 second'",
  ])("abierto, no cambia: %s", async (cambio) => {
    await enlace();
    expect(await error(`UPDATE enlace_acceso SET ${cambio}`)).toMatch(/un enlace no se cambia/);
  });

  test.each([
    "cerrado_en = NULL, cierre = NULL",
    "cierre = 'reemplazado'",
    "cerrado_en = cerrado_en + interval '1 second'",
  ])("cerrado, no se reabre ni cambia: %s", async (cambio) => {
    await enlace({ cierre: "usado" });
    expect(await error(`UPDATE enlace_acceso SET ${cambio}`)).toMatch(/un enlace no se cambia/);
  });
});

describe("reto_gastado", () => {
  const reto = (byte: string, largo: number, proposito: string) =>
    `INSERT INTO reto_gastado (huella, proposito, vence_en) VALUES (decode(repeat('${byte}', ${largo}), 'hex'), '${proposito}', now())`;

  test("huella de 32 bytes, propósito de la lista y sin repetir", async () => {
    expect(await error(reto("ab", 32, "registro"))).toBe("");
    expect(await error(reto("ab", 31, "registro"))).toMatch(/reto_gastado_huella_32/);
    expect(await error(reto("ab", 32, "otro"))).toMatch(/reto_gastado_proposito_lista/);
    expect(await error(reto("ab", 32, "entrada"), [reto("ab", 32, "registro")])).toMatch(/23505|already exists/);
  });
});

describe("la sesión guarda con qué llave se abrió", () => {
  test("es una llave que existe y no cambia después", async () => {
    const { id } = await llave();
    await sembrarSesion(migrador, { usuario: USUARIO });
    expect(await error(`UPDATE sesion SET llave_id = gen_random_uuid()`)).toMatch(/no se alarga ni se reabre/);
    expect(await error(`UPDATE sesion SET llave_id = '${id}'`)).toMatch(/no se alarga ni se reabre/);
    const insertar = (llaveId: string) => `INSERT INTO sesion (usuario_id, huella, vence_en, inactividad_min, llave_id)
      VALUES ('${USUARIO}', decode(repeat('ef', 32), 'hex'), now() + interval '1 hour', 30, '${llaveId}')`;
    expect(await error(insertar(id))).toBe("");
    expect(await error(insertar(uuidDe("1")))).toMatch(/sesion_llave_id_fkey/);
  });
});

/** Los nombres que aparecen en un trozo del código de la línea de TypeScript. */
function literalesDe(archivo: string, patron: RegExp): string[] {
  const codigo = readFileSync(fileURLToPath(new URL(`../../src/acceso/${archivo}`, import.meta.url)), "utf8");
  const trozo = patron.exec(codigo)?.[1];
  if (!trozo) throw new Error(`No se encontró la lista en ${archivo}.`);
  return trozo.match(/[a-z_]+(?=")|^\s*[a-z_]+(?=:)/gm)?.map((t) => t.trim()) ?? [];
}

describe("intento_acceso", () => {
  const MOTIVOS = () => literalesDe("fallos.ts", /const MOTIVOS[^=]*= \{([^}]*)\}/);
  const fila = (operacion: string, motivo: string, ids = `gen_random_uuid(), NULL`) =>
    `INSERT INTO intento_acceso (hora, operacion, motivo, llave_id, enlace_id, cantidad)
     VALUES (date_trunc('hour', now()), '${operacion}', '${motivo}', ${ids}, 1)`;
  const admitidos = async (columna: "motivo" | "operacion"): Promise<string[]> => {
    const [restriccion] = await arranque.$queryRawUnsafe<Array<{ texto: string }>>(
      `SELECT pg_get_constraintdef(oid) AS texto FROM pg_constraint WHERE conname = 'intento_acceso_${columna}_lista'`,
    );
    return [...(restriccion?.texto.matchAll(/'([a-z_]+)'::text/g) ?? [])].map((m) => m[1]!).sort();
  };

  test("los motivos de la base son los de fallos.ts, que incluyen los de webauthn.ts", async () => {
    const deWebauthn = literalesDe("webauthn.ts", /export type MotivoDeRechazo =([^;]*);/);
    const deFallos = MOTIVOS();
    expect(deWebauthn.length).toBeGreaterThan(5);
    expect(deFallos).toEqual(expect.arrayContaining(deWebauthn));
    expect(await admitidos("motivo")).toEqual([...deFallos].sort());
    // El tipo frena en `typecheck` lo que la lectura del texto no viera.
    const porTipo: Record<Motivo, true> = Object.fromEntries(deFallos.map((m) => [m, true])) as Record<Motivo, true>;
    expect(Object.keys(porTipo).sort()).toEqual(await admitidos("motivo"));
  });

  test("las operaciones de la base son las de fallos.ts", async () => {
    const operaciones = literalesDe("fallos.ts", /export type Fallo = Readonly<\{ operacion:([^;]*);/);
    expect(operaciones).toEqual(["registro", "entrada"]);
    expect(await admitidos("operacion")).toEqual([...operaciones].sort());
    expect(await error(fila("otra", "contador"))).toMatch(/intento_acceso_operacion_lista/);
    expect(await error(fila("entrada", "otra_cosa"))).toMatch(/intento_acceso_motivo_lista/);
  });

  test("una llave o un enlace, exactamente uno, y cantidad positiva", async () => {
    expect(await error(fila("entrada", "contador"))).toBe("");
    expect(await error(fila("registro", "enlace", "NULL, gen_random_uuid()"))).toBe("");
    for (const ids of ["NULL, NULL", "gen_random_uuid(), gen_random_uuid()"]) {
      expect(await error(fila("entrada", "contador", ids))).toMatch(/intento_acceso_un_solo_objeto/);
    }
    expect(await error("UPDATE intento_acceso SET cantidad = 0", [fila("entrada", "contador")])).toMatch(
      /intento_acceso_cantidad_positiva/,
    );
  });

  test("una sola fila por hora, operación, motivo y objeto, también con el otro id nulo", async () => {
    const igual = fila("entrada", "contador", `'${uuidDe("a")}', NULL`);
    expect(await error(igual, [igual])).toMatch(/23505|already exists/);
  });
});

describe("auditoría de la cuenta, acciones nuevas", () => {
  test.each([
    "ALTA_ADMIN",
    "ENLACE_CREADO",
    "LLAVE_REGISTRADA",
    "LLAVES_REVOCADAS",
    "USUARIO_BAJA",
    "SESIONES_CERRADAS_POR_REVOCACION",
    "SESIONES_CERRADAS_POR_ADMIN",
    "ENLACE_CERRADO_POR_ADMIN",
    "PURGA",
    "AVISO_CARGADO",
    "AVISO_CONFIRMADO",
    "AVISOS_APAGADOS", "AVISOS_ENCENDIDOS", "AVISO_NUMERO_CAMBIADO",
  ])("admite %s con actor, llave y enlace", async (accion) => {
    const sentencia = `INSERT INTO auditoria_cuenta (usuario_id, actor_id, llave_id, enlace_id, accion)
      VALUES ('${USUARIO}', '${OTRO}', gen_random_uuid(), gen_random_uuid(), '${accion}')`;
    expect(await error(sentencia)).toBe("");
  });

  test("el actor es un usuario que existe", async () => {
    const sentencia = `INSERT INTO auditoria_cuenta (usuario_id, actor_id, accion) VALUES ('${USUARIO}', '${uuidDe("1")}', 'ALTA_ADMIN')`;
    expect(await error(sentencia)).toMatch(/auditoria_cuenta_actor_id_fkey/);
  });
});

describe("la purga busca por vencimiento", () => {
  test.each(["sesion", "enlace_acceso", "reto_gastado"])("%s tiene un índice por vence_en", async (tabla) => {
    const indices = await arranque.$queryRaw<Array<{ definicion: string }>>`
      SELECT indexdef AS definicion FROM pg_indexes WHERE schemaname = 'public' AND tablename = ${tabla}`;
    expect(indices.map((i) => i.definicion)).toContain(
      `CREATE INDEX ${tabla}_vence_en_idx ON public.${tabla} USING btree (vence_en)`,
    );
  });
});

const TABLAS_NUEVAS = ["llave_acceso", "enlace_acceso", "reto_gastado", "intento_acceso"];

describe("nadie más toca las tablas nuevas", () => {
  const roles = () =>
    [
      ["vs010_app", () => app],
      ["vs010_agente", () => agente],
      ["vs010_ingreso", () => ingreso],
    ] as const;

  test.each(roles())("%s no las lee ni las escribe", async (_rol, db) => {
    for (const tabla of TABLAS_NUEVAS) {
      const columna = tabla === "intento_acceso" ? "cantidad" : tabla === "reto_gastado" ? "huella" : "id";
      for (const sentencia of [
        `SELECT * FROM ${tabla}`,
        `INSERT INTO ${tabla} DEFAULT VALUES`,
        `UPDATE ${tabla} SET ${columna} = ${columna}`,
        `DELETE FROM ${tabla}`,
      ]) {
        await expect(db().$executeRawUnsafe(sentencia), sentencia).rejects.toThrow(/permission denied/);
      }
    }
  });
});
