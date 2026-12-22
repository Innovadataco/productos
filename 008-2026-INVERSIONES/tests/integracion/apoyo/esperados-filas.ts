// Filas de movimiento_esperado por SQL, para las pruebas que corren como inv_app REAL (esperados-version-secuencia y esperados-clave-natural; INV-SPEC-18, F3c).
// Siembra lo que una fila necesita (usuario, especie, carga, fila de origen y decreto) y arma filas válidas cuya `clave` es, por omisión, la REAL: el sha256 (hex) de
// ["DIVIDENDO", instrumentoId, tipoDividendo, 'AAAA-MM-DD', cuota], idéntica byte a byte a `claveDeEsperado` (src/esperados/planificar.ts). Desde la revisión N1 la base la exige a todo rol
// que no sea el dueño: una fila con una clave inventada ya no entra como inv_app (solo la siembra del dueño puede traer una `claveFicticia`).
// No es una prueba (no termina en .test.ts). Datos inventados; fechas de 2027. Solo bases *_test.
import { createHash } from "node:crypto";
import { expect } from "vitest";
import type { TxApp } from "./inv-app-real";

export type Valor = string | number | boolean | null;
export const lit = (v: Valor): string => (v === null ? "NULL" : typeof v === "string" ? `'${v.replace(/'/g, "''")}'` : String(v));

export interface Base {
  readonly instrumentoId: string;
  readonly decretoId: string;
}

export const ANUNCIO = "2027-03-17";
export const EX = "2027-05-12";
export const PAGO = "2027-05-19";

const corrida = Date.now().toString(36);
let n = 0;
/** Un sufijo único por corrida y por llamada. */
export const unico = (): string => `${corrida}-${(n += 1)}`;

/** Un hash que no sea el de ninguna clave natural: para las claves que siembra el DUEÑO a mano (el no dueño ya no puede usarlas). */
export const claveFicticia = (c: string): string => c.repeat(64);

export interface CamposNaturales {
  readonly instrumentoId: string;
  readonly tipoDividendo: string;
  /** AAAA-MM-DD. */
  readonly fechaAnuncio: string;
  readonly cuota: number;
}

/** La clave que calcula el módulo (planificar.ts): sha256 hex de JSON.stringify(["DIVIDENDO", instrumentoId, tipoDividendo, fechaAnuncio, cuota]), sin espacios. */
export const claveReal = (c: CamposNaturales): string =>
  createHash("sha256").update(JSON.stringify(["DIVIDENDO", c.instrumentoId, c.tipoDividendo, c.fechaAnuncio, c.cuota])).digest("hex");

/** La clave real del dividendo ORDINARIO de la especie de `b` con el anuncio de siempre y la cuota dada (1 por omisión). */
export const claveDe = (b: Base, cuota = 1): string => claveReal({ instrumentoId: b.instrumentoId, tipoDividendo: "ORDINARIO", fechaAnuncio: ANUNCIO, cuota });

/** Lo que siembra el dueño: usuario, especie, carga, fila de origen y decreto. Devuelve a qué apuntan los esperados. `instrumentoId` fija el id de la especie (por omisión, el que genera Prisma). */
export async function sembrarBase(tx: TxApp, instrumentoId?: string): Promise<Base> {
  const u = await tx.usuario.create({ data: { email: `esperados-fila-${unico()}@ejemplo.invalid`, rol: "DUENO" } });
  const especie = await tx.instrumento.create({
    data: { ...(instrumentoId === undefined ? {} : { id: instrumentoId }), tipo: "ACCION", nemotecnico: `FICTS${unico().toUpperCase()}`, nombre: "Acción ficticia" },
  });
  const carga = await tx.cargaArchivo.create({ data: { tipoFuente: "REGISTRO_DECRETOS", nombreArchivo: "decretos.ficticio.csv", sha256: "c".repeat(64), estado: "CARGADO", cargadoPorId: u.id } });
  // La llave natural que exige el disparador diferido fila_fuente_decretos_usada (guardarPlan fuerza los diferidos): sha256 de ["REGISTRO_DECRETOS", especie, tipo, anuncio, cuota, versión].
  const claveNatural = createHash("sha256").update(JSON.stringify(["REGISTRO_DECRETOS", especie.id, "ORDINARIO", ANUNCIO, 1, 1])).digest("hex");
  const fila = await tx.filaFuente.create({ data: { tipoFuente: "REGISTRO_DECRETOS", claveNatural, ocurrencia: 1, primeraCargaId: carga.id, primeraFilaNo: 2, crudo: { ficticio: true } } });
  const decretoId = `dd-${unico()}`;
  await tx.$executeRaw`INSERT INTO "dividendo_decretado" ("id", "instrumentoId", "tipo", "valorPorAccion", "fechaPago", "referenciaOficial", "filaFuenteId", "fechaAnuncio", "cuota", "fechaEx", "version", "anulada", "moneda")
     VALUES (${decretoId}, ${especie.id}, 'ORDINARIO'::"TipoDividendo", 37.91, ${PAGO}::date, 'https://www.superfinanciera.gov.co/ficticio/decreto?id=1237', ${fila.id}, ${ANUNCIO}::date, 1, ${EX}::date, 1, false, 'COP'::"Moneda")`;
  return { instrumentoId: especie.id, decretoId };
}

/**
 * Un esperado COP vigente, sin retención, con solo las columnas que inv_app puede insertar (27 + parametrosVersionId y calculoVersion por omisión). Si `cambios` no trae `clave`, la
 * clave es la REAL de los campos naturales que quedan tras los cambios (instrumentoId, tipoDividendo, fechaAnuncio, cuota).
 */
export const FILA = (b: Base, cambios: Record<string, Valor> = {}): Record<string, Valor> => {
  const f: Record<string, Valor> = {
    id: `esp-${unico()}`, tipo: "DIVIDENDO", clave: "", version: 1, instrumentoId: b.instrumentoId, tipoDividendo: "ORDINARIO", fechaAnuncio: ANUNCIO, cuota: 1,
    decretoId: b.decretoId, decretoVersion: 1, estado: "ESPERADO", motivo: null, fechaDerecho: EX, fechaPago: PAGO, cantidad: 100, cantidadFija: true,
    monedaDecreto: "COP", valorPorAccion: "37.91", bruto: "3791.00", brutoCop: "3791.00", retencionCop: null, netoCop: "3791.00", retencionOrigen: "SIN_DATO", retencionTasa: null,
    trmValor: null, trmDesde: null, provisional: false, ...cambios,
  };
  return { ...f, clave: cambios["clave"] ?? claveReal({ instrumentoId: String(f["instrumentoId"]), tipoDividendo: String(f["tipoDividendo"]), fechaAnuncio: String(f["fechaAnuncio"]), cuota: Number(f["cuota"]) }) };
};

export const sqlInsertar = (f: Record<string, Valor>): string =>
  `INSERT INTO "movimiento_esperado" (${Object.keys(f).map((k) => `"${k}"`).join(", ")}) VALUES (${Object.values(f).map(lit).join(", ")})`;

/** Inserta por SQL con el rol de la transacción (el dueño en la siembra, inv_app en los pasos). */
export async function insertar(tx: TxApp, f: Record<string, Valor>): Promise<string> {
  await tx.$executeRawUnsafe(sqlInsertar(f));
  return String(f["id"]);
}

export const retirar = (tx: TxApp, clave: string, version: number): Promise<number> =>
  tx.$executeRawUnsafe(`UPDATE "movimiento_esperado" SET "reemplazadoEn" = now() WHERE tipo = 'DIVIDENDO' AND clave = '${clave}' AND version = ${version} AND "reemplazadoEn" IS NULL`);

/** «SQLSTATE: mensaje» de un error de Prisma (el de una sentencia cruda trae `meta`; el de una operación del cliente, solo el texto). */
export function textoDeError(e: unknown): string {
  const meta = (e as { meta?: { code?: string; message?: string } }).meta;
  return `${meta?.code ?? "?"}: ${meta?.message ?? (e instanceof Error ? e.message : String(e))}`;
}

/** Corre `accion` en un SAVEPOINT; devuelve «SQLSTATE: mensaje» si falló (la transacción sigue viva) o null. */
export async function intentarCon(tx: TxApp, accion: () => Promise<unknown>): Promise<string | null> {
  await tx.$executeRawUnsafe("SAVEPOINT intento");
  try {
    await accion();
    await tx.$executeRawUnsafe("RELEASE SAVEPOINT intento");
    return null;
  } catch (e) {
    await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT intento");
    return textoDeError(e);
  }
}

/** Corre una sentencia en un SAVEPOINT; devuelve «SQLSTATE: mensaje» si falló o null. */
export const intentar = (tx: TxApp, sentencia: string): Promise<string | null> => intentarCon(tx, () => tx.$executeRawUnsafe(sentencia));

/** El caso debe RECHAZARSE y por lo dicho: si la base lo aceptó (null), el mensaje lo dice. */
export function rechazado(error: string | null, patron: RegExp, que: string): void {
  expect(error, `${que}: la base lo ACEPTÓ (debía rechazarlo)`).not.toBeNull();
  expect(error ?? "").toMatch(patron);
}

export const versionesDe = async (tx: TxApp, clave: string): Promise<{ version: number; vigente: boolean }[]> =>
  (await tx.$queryRawUnsafe<{ version: number; vigente: boolean }[]>(`SELECT version::int AS version, "reemplazadoEn" IS NULL AS vigente FROM movimiento_esperado WHERE tipo = 'DIVIDENDO' AND clave = '${clave}' ORDER BY version`));
