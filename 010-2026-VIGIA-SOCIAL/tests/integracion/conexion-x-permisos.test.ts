/** Lo que cada rol real puede y no puede con la conexión de X, y los pasos de TRANSICIONES contra el disparador. */
import type { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { MOTIVOS_X } from "@/conexion-x/contrato";
import { ESTADOS_FILA, ROLES_X, type EstadoFila, type RolX } from "@/conexion-x/tipos";
import { motivoPermitido, TRANSICIONES } from "@/conexion-x/transiciones";
import { conectar } from "./apoyo/conexiones";
import { CLIENTES, sembrarConexion } from "./apoyo/conexion-x";
import { vaciarBase } from "./apoyo/limpieza";
import { intentar, pasarARol, sinDejarRastro } from "./apoyo/transacciones";

const [A, B] = CLIENTES;
const ID = "00000000-0000-4000-8000-000000000001";
const CUENTA = "1234567890";
const SOBRE = `'{"v":1,"kid":"v1","iv":"aXY=","tag":"dGFn","ct":"x"}'::jsonb`;
const LECTURA = "ARRAY['tweet.read','users.read','offline.access']";
const EN_UNA_HORA = "now() + interval '1 hour'";
const ROL_PG = { web: "vs010_app", agente: "vs010_agente", migrador: "vs010_migrador" } as const;
const SIN_PERMISO = /42501|permission denied|row-level security/;

let arranque: PrismaClient;

beforeAll(async () => {
  arranque = conectar("ARRANQUE");
  await sembrarConexion(arranque);
});

afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await arranque?.$disconnect();
});

const PERMISO = { permiso_sobre: SOBRE, llave_version: "1", permisos: LECTURA, acceso_vence_en: EN_UNA_HORA, acceso_emitido_en: "now()" };
const CUENTAS = { cuenta_x_id: `'${CUENTA}'`, cuenta_usuario: "'inventada'", cuenta_nombre: "'Inventada'" };

/** Una fila válida en cada estado. */
function columnasDe(estado: EstadoFila): Record<string, string> {
  const base = { id: `'${ID}'`, cliente_id: `'${A.id}'`, iniciada_por: `'${A.usuarios[0]}'`, creada_en: "now()", orden: "1", estado: `'${estado}'` };
  if (estado === "canjeando") return { ...base, vence_en: EN_UNA_HORA };
  if (estado === "identificando") return { ...base, ...PERMISO, vence_en: EN_UNA_HORA };
  if (estado === "por_confirmar") return { ...base, ...PERMISO, ...CUENTAS, vence_en: EN_UNA_HORA };
  if (estado === "vigente") return { ...base, ...PERMISO, ...CUENTAS, confirmada_en: "now()" };
  if (estado === "por_retirar") return { ...base, ...PERMISO, motivo: "'pedido'", retiro_pedido_en: "now()", retiros_enviados: "1" };
  return { ...base, motivo: "'pedido'" };
}

/** Siembra la fila sin disparadores y la mira con el rol pedido; todo se deshace. */
function conFila<T>(
  estado: EstadoFila,
  rol: RolX | null,
  revisar: (tx: Prisma.TransactionClient) => Promise<T>,
  quien: { cliente: string; usuario: string } = { cliente: A.id, usuario: A.usuarios[0] },
  antes: string[] = [],
): Promise<T> {
  const columnas = columnasDe(estado);
  const sembrar = [
    "SET LOCAL session_replication_role = replica",
    `INSERT INTO x_cuenta (cliente_id, cuenta_x_id) VALUES ('${A.id}', '${CUENTA}')`,
    `INSERT INTO x_autorizacion (${Object.keys(columnas).join(", ")}) VALUES (${Object.values(columnas).join(", ")})`,
    "SET LOCAL session_replication_role = origin",
    ...antes,
  ];
  return sinDejarRastro(arranque, sembrar, async (tx) => {
    if (rol) await pasarARol(tx, ROL_PG[rol], quien);
    return revisar(tx);
  });
}

const PROHIBIDAS_A_LA_WEB = [
  "SELECT permiso_sobre FROM x_autorizacion",
  "SELECT * FROM x_autorizacion",
  "SELECT llave_version FROM x_autorizacion",
  "SELECT turno_id FROM x_autorizacion",
  "UPDATE x_autorizacion SET revisar_en_x = true RETURNING permiso_sobre",
  "UPDATE x_autorizacion SET revisar_en_x = true RETURNING *",
  "UPDATE x_autorizacion SET revisar_en_x = (permiso_sobre IS NOT NULL)",
  "UPDATE x_autorizacion SET permiso_sobre = permiso_sobre",
  "UPDATE x_autorizacion SET revisar_en_x = true WHERE permiso_sobre IS NOT NULL",
  "DELETE FROM x_autorizacion",
  "UPDATE x_cuenta SET es_duena = true, duena_marcada_en = now()",
  `INSERT INTO x_cuenta (cliente_id, cuenta_x_id, es_duena, duena_marcada_en) VALUES ('${B.id}', '1', true, now())`,
];

describe("la web entrega el permiso y no lo vuelve a leer", () => {
  test.each(ESTADOS_FILA)("en %s", async (estado) => {
    await conFila(estado, "web", async (tx) => {
      for (const sql of PROHIBIDAS_A_LA_WEB) expect((await intentar(tx, sql)).error, sql).toMatch(SIN_PERMISO);
    });
  });
});

describe("el agente", () => {
  test("no crea, no borra, no confirma ni marca dueña", async () => {
    await conFila("por_confirmar", "agente", async (tx) => {
      for (const sql of [
        "DELETE FROM x_autorizacion",
        `INSERT INTO x_cuenta (cliente_id, cuenta_x_id) VALUES ('${B.id}', '1')`,
        "UPDATE x_cuenta SET es_duena = true, duena_marcada_en = now()",
        "SELECT state_huella FROM x_intento",
      ]) {
        expect((await intentar(tx, sql)).error, sql).toMatch(SIN_PERMISO);
      }
      // Dos barreras: no puede escribir `confirmada_en`, y sin ella el disparador tampoco lo deja pasar.
      const confirmar = "UPDATE x_autorizacion SET estado = 'vigente', vence_en = NULL";
      expect((await intentar(tx, `${confirmar}, confirmada_en = now()`)).error).toMatch(SIN_PERMISO);
      expect((await intentar(tx, confirmar)).error).toMatch(/no está permitido/);
    });
  });
});

describe("un cliente no ve nada de otro", () => {
  test.each(["web", "agente"] as const)("%s", async (rol) => {
    const deB = { cliente: B.id, usuario: B.usuarios[0] };
    await conFila("vigente", rol, async (tx) => {
      expect(await tx.$queryRawUnsafe("SELECT id FROM x_autorizacion")).toEqual([]);
      expect(await tx.$queryRawUnsafe("SELECT cliente_id FROM x_cuenta")).toEqual([]);
      const retirar = "UPDATE x_autorizacion SET estado = 'por_retirar', motivo = 'pedido'";
      expect(await intentar(tx, retirar)).toEqual({ filas: 0, error: "" });
    }, deB);
  });
});

describe("el permiso de más", () => {
  test.each([
    ["uno de más", "ARRAY['tweet.read','users.read','offline.access','tweet.write']"],
    ["uno cambiado", "ARRAY['tweet.read','users.read','tweet.write']"],
    ["uno repetido", "ARRAY['tweet.read','tweet.read','users.read']"],
  ])("%s no entra", async (_caso, permisos) => {
    await conFila("canjeando", "web", async (tx) => {
      const sql = `UPDATE x_autorizacion SET estado = 'identificando', permiso_sobre = ${SOBRE}, llave_version = 1,
        permisos = ${permisos}, acceso_vence_en = ${EN_UNA_HORA}, acceso_emitido_en = now()`;
      expect((await intentar(tx, sql)).error).toMatch(/x_autorizacion_solo_lectura/);
    });
  });
});

/** Solo las columnas que ese paso toca. */
function pasoA(de: EstadoFila, a: EstadoFila, motivo: string | null): string {
  const m = motivo === null ? "NULL" : `'${motivo}'`;
  const cambios: Record<EstadoFila, Record<string, string>> = {
    canjeando: { vence_en: EN_UNA_HORA },
    identificando: { ...PERMISO, vence_en: EN_UNA_HORA },
    por_confirmar: { ...CUENTAS, vence_en: EN_UNA_HORA },
    vigente: { vence_en: "NULL", confirmada_en: "now()" },
    por_retirar: {},
    // Sin comprobar el retiro solo se cierra a revisar en X.
    cerrada: de === "por_retirar" ? { revisar_en_x: "true" } : {},
  };
  const todo = { estado: `'${a}'`, motivo: m, ...cambios[a] };
  return `UPDATE x_autorizacion SET ${Object.entries(todo).map(([c, v]) => `${c} = ${v}`).join(", ")}`;
}

/** Cerrar lo que se estaba retirando no lleva motivo propio: conserva el que tenía. */
function esperado(rol: RolX, de: EstadoFila, a: EstadoFila, motivo: string | null): boolean {
  if (de === "por_retirar") return motivo === "pedido" && motivoPermitido(rol, de, a, null);
  return motivoPermitido(rol, de, a, motivo as never);
}

const TODAS_LAS_COLUMNAS = ["GRANT UPDATE ON x_autorizacion TO vs010_app, vs010_agente"];
const DEL_DISPARADOR = /vs010: (ese paso|sin cambiar de estado)/;

function pasosDesde(de: EstadoFila, rol: RolX) {
  return ESTADOS_FILA.filter((e) => e !== de).flatMap((a) => {
    const motivos = a === "por_retirar" || a === "cerrada" ? [null, ...MOTIVOS_X] : [null];
    return motivos.map((motivo) => ({ a, motivo, vale: esperado(rol, de, a, motivo) }));
  });
}

describe.each(ROLES_X)("TRANSICIONES contra el disparador · %s", (rol) => {
  test.each(ESTADOS_FILA)("desde %s: lo permitido pasa con los permisos del rol", { timeout: 60_000 }, async (de) => {
    const fallan: string[] = [];
    await conFila(de, rol, async (tx) => {
      for (const p of pasosDesde(de, rol).filter((x) => x.vale)) {
        const r = await intentar(tx, pasoA(de, p.a, p.motivo));
        if (r.filas !== 1) fallan.push(`${p.a} ${p.motivo} ${r.error.slice(-160)}`);
      }
    });
    expect(fallan).toEqual([]);
  });

  test.each(ESTADOS_FILA)("desde %s: lo demás lo rechaza el disparador", { timeout: 60_000 }, async (de) => {
    const distintos: string[] = [];
    const revisar = async (tx: Prisma.TransactionClient) => {
      for (const p of pasosDesde(de, rol).filter((x) => !x.vale)) {
        const r = await intentar(tx, pasoA(de, p.a, p.motivo));
        if (!DEL_DISPARADOR.test(r.error)) distintos.push(`${p.a} ${p.motivo} ${r.filas} ${r.error.slice(-160)}`);
      }
    };
    await conFila(de, rol, revisar, undefined, TODAS_LAS_COLUMNAS);
    expect(distintos).toEqual([]);
  });
});

/** Los avisos de corte que deja un paso, contados antes de deshacerlo. */
function cortesTras(rol: RolX, de: EstadoFila, a: EstadoFila, motivo: string | null): Promise<number> {
  return conFila(de, rol, async (tx) => {
    expect(await tx.$executeRawUnsafe(pasoA(de, a, motivo))).toBe(1);
    await tx.$executeRawUnsafe("RESET SESSION AUTHORIZATION");
    const [fila] = await tx.$queryRawUnsafe<Array<{ n: number }>>(
      "SELECT count(*)::int AS n FROM aviso_cola WHERE tipo = 'corte'",
    );
    return fila!.n;
  });
}

describe("el aviso de corte, en cada paso de TRANSICIONES", () => {
  const casos = TRANSICIONES.flatMap((t) => {
    // Cerrar lo que se estaba retirando conserva el motivo que tenía.
    const sinMotivo = t.de === "por_retirar" ? ["pedido"] : [null];
    return (t.motivos.length ? t.motivos : sinMotivo).map((motivo) => [t.rol, t.de, t.a, motivo] as const);
  });

  test.each(casos)("%s: %s → %s (%s)", async (rol, de, a, motivo) => {
    const avisa = de === "vigente" && (a === "por_retirar" || a === "cerrada") && motivo !== "baja";
    expect(await cortesTras(rol, de, a, motivo)).toBe(avisa ? 1 : 0);
  });
});
