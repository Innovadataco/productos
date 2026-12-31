/** Apoyo de las unitarias de los comandos de cuenta: una base simulada que anota cada sentencia y responde filas. */
import { expect } from "vitest";
import type { Transaccion } from "@/db/con-cliente";
import { ErrorMostrable } from "@/errores";

const uuidDe = (digito: string): string => [8, 4, 4, 4, 12].map((largo) => digito.repeat(largo)).join("-");

export const MIGRADOR = { actual: "vs010_migrador", sesion: "vs010_migrador", rolsuper: false, rolbypassrls: false };
export const OPERADORA = { id: uuidDe("a"), correo: "operadora@ejemplo.example", estado: "activo", admin: true };
export const COMUN = { id: uuidDe("b"), correo: "comun@ejemplo.example", estado: "activo", admin: false };
export const RETIRADA = { id: uuidDe("c"), correo: "retirada@ejemplo.example", estado: "baja", admin: false };
export const LLAVE = uuidDe("e");
export const LLAVE_AJENA = uuidDe("f");

export type Sentencia = Readonly<{ sql: string; valores: readonly unknown[] }>;

type Opciones = Readonly<{
  rol?: object;
  /** Filas de `llave_acceso`, con su dueño. */
  llaves?: ReadonlyArray<Readonly<{ usuarioId: string; fila: Readonly<{ id: string }> }>>;
  revocadas?: ReadonlyArray<object>;
  cambiadas?: number;
  /** La sentencia que contenga este texto falla como un candado ocupado. */
  ocupada?: string;
}>;

export function baseDeCuentas(opciones: Opciones = {}) {
  const { rol = MIGRADOR, llaves = [], revocadas = [{ llaves: 1, enlaces: 0, sesiones: 2 }] } = opciones;
  const sentencias: Sentencia[] = [];
  const usuarios = [OPERADORA, COMUN, RETIRADA];

  function anotar(partes: TemplateStringsArray, valores: unknown[]): string {
    const sql = partes.join("?").replace(/\s+/g, " ").trim();
    sentencias.push({ sql, valores });
    if (opciones.ocupada && sql.includes(opciones.ocupada)) {
      throw Object.assign(new Error("candado ocupado (inventado)"), { meta: { code: "55P03" } });
    }
    return sql;
  }

  function filas(sql: string, valores: unknown[]): unknown[] {
    if (sql.includes("pg_roles")) return [rol];
    if (sql.startsWith("SET LOCAL")) return [];
    if (sql.includes("vs010_llaves_revocar")) return [...revocadas];
    if (sql.includes("FROM llave_acceso")) {
      const propias = llaves.filter((l) => valores.includes(l.usuarioId));
      return propias.filter((l) => !sql.includes("l.id = ?") || valores.includes(l.fila.id)).map((l) => l.fila);
    }
    const hallado = usuarios.find((u) => u.correo === valores[0]);
    if (!hallado) return [];
    if (sql.includes("JOIN administrador_idc") && !hallado.admin) return [];
    if (sql.includes("u.estado = 'activo'") && hallado.estado !== "activo") return [];
    return [{ id: hallado.id }];
  }

  const tx = {
    $queryRaw: async (partes: TemplateStringsArray, ...valores: unknown[]) => filas(anotar(partes, valores), valores),
    $executeRaw: async (partes: TemplateStringsArray, ...valores: unknown[]) => {
      const sql = anotar(partes, valores);
      return sql.startsWith("UPDATE usuario") ? (opciones.cambiadas ?? 1) : 1;
    },
  } as unknown as Transaccion;

  /** Las sentencias que cambian datos, incluida la función que revoca. */
  const escrituras = () => sentencias.filter((s) => /^(INSERT|UPDATE|DELETE)|vs010_llaves_revocar/.test(s.sql));
  const posicion = (texto: string) => sentencias.findIndex((s) => s.sql.includes(texto));
  return { tx, sentencias, escrituras, posicion };
}

/** El mensaje de un fallo previsto. */
export const fallo = (promesa: Promise<unknown>): Promise<string> =>
  promesa.then(
    () => "no falló",
    (error: unknown) => {
      expect(error).toBeInstanceOf(ErrorMostrable);
      return (error as Error).message;
    },
  );
