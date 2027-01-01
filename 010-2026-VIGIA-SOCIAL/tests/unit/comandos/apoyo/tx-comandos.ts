/** Una base falsa para los comandos: anota lo que cada transacción hace y responde según el estado que se le dé. */
import type { Transaccion } from "@/db/con-cliente";

export const uuidDe = (digito: string): string => [8, 4, 4, 4, 12].map((largo) => digito.repeat(largo)).join("-");
export const CLIENTE = uuidDe("c");
export const MIGRADOR = { actual: "vs010_migrador", sesion: "vs010_migrador", rolsuper: false, rolbypassrls: false };
export const SIN_PENDIENTES = Object.freeze({ porRetirar: 0, abiertas: 0, sinEnvio: 0, enCurso: 0, vivas: 0 });
export type Retiros = { -readonly [C in keyof typeof SIN_PENDIENTES]: number };

export interface Mundo {
  rol: object;
  cliente: "activo" | "baja" | null;
  /** Lo que `cortar` encuentra: sin ids no hay conexión. */
  ids: string | null;
  abierta: Record<string, unknown> | null;
  /** `enBaja`: la mirada de la transacción que ya tomó los bloqueos. */
  retiros: (enBaja: boolean) => Partial<Retiros>;
  detalles: unknown[];
  leido: { publicaciones: number; analisis: number; totales: number; seguidores: number; fuentes: number };
  intentos: number;
  cuenta: { esDuena: boolean } | null;
  /** Retiros que ya esperaban antes de cambiar de cuenta. */
  pendientes: number;
  /** El error con que la base rechaza la marca de baja. */
  rechazo: string | null;
  /** Una sentencia que falla como un candado ocupado. */
  ocupada: string | null;
}

export function crearMundo(cambios: Partial<Mundo> = {}) {
  const mundo: Mundo = {
    rol: MIGRADOR, cliente: "activo", ids: null, abierta: null, retiros: () => SIN_PENDIENTES, detalles: [],
    leido: { publicaciones: 3, analisis: 2, totales: 1, seguidores: 8, fuentes: 2 }, intentos: 1,
    cuenta: { esDuena: false }, pendientes: 0, rechazo: null, ocupada: null, ...cambios,
  };
  const pasos: string[] = [];
  const escrituras: Array<{ sql: string; valores: unknown[] }> = [];
  let abiertas = 0;
  let bloqueada = false;

  const responder = (sql: string): unknown[] => {
    if (sql.includes("pg_roles")) return [mundo.rol];
    if (sql.includes("FROM cliente")) return mundo.cliente ? [{ estado: mundo.cliente }] : [];
    if (sql.includes("WITH apuradas")) return [{ ids: mundo.ids }];
    if (sql.includes('"sinEnvio"')) return [{ ...SIN_PENDIENTES, ...mundo.retiros(bloqueada) }];
    if (sql.includes("AS ocupadas")) {
      return [{ porRetirar: mundo.retiros(false).porRetirar ?? 0, ocupadas: 0, revisarEnX: false }];
    }
    if (sql.includes("FROM auditoria")) return mundo.detalles.map((detalle) => ({ detalle }));
    if (sql.includes("AS publicaciones")) return [mundo.leido];
    if (sql.includes("FROM x_intento")) {
      const { intentos, cuenta, pendientes } = mundo;
      return [{ intentos, cuenta: cuenta !== null, duena: cuenta?.esDuena ?? false, pendientes }];
    }
    if (sql.includes("count(*)::int AS vivas")) return [{ vivas: 1 }];
    return [];
  };
  const correr = (sql: string, valores: unknown[]) => {
    pasos.push(sql);
    if (mundo.ocupada && sql.includes(mundo.ocupada)) {
      throw Object.assign(new Error("inventado"), { meta: { code: "55P03" } });
    }
    if (mundo.rechazo && sql.startsWith("UPDATE cliente")) throw new Error(mundo.rechazo);
    if (sql.includes("vs010:conexion-x")) bloqueada = true;
    if (/^(?:INSERT|UPDATE|DELETE)|vs010_borrar_lo_leido/.test(sql)) escrituras.push({ sql, valores });
  };
  const limpio = (texto: string) => texto.replace(/\s+/g, " ").trim();
  const plantilla = (partes: TemplateStringsArray) => limpio(partes.join("?"));
  const tx = {
    $queryRaw: async (partes: TemplateStringsArray, ...valores: unknown[]) => {
      correr(plantilla(partes), valores);
      return responder(plantilla(partes));
    },
    $executeRaw: async (partes: TemplateStringsArray, ...valores: unknown[]) => {
      correr(plantilla(partes), valores);
      return 1;
    },
    $queryRawUnsafe: async (sql: string, ...valores: unknown[]) => {
      correr(limpio(sql), valores);
      return mundo.abierta ? [mundo.abierta] : [];
    },
    $executeRawUnsafe: async (sql: string, ...valores: unknown[]) => {
      correr(limpio(sql), valores);
      return 1;
    },
  } as unknown as Transaccion;

  const transaccion = async <T>(fn: (t: Transaccion) => Promise<T>): Promise<T> => {
    abiertas += 1;
    bloqueada = false;
    try {
      return await fn(tx);
    } finally {
      abiertas -= 1;
    }
  };
  const escritas = () => escrituras.map((e) => e.sql);
  return { mundo, tx, transaccion, pasos, escrituras, escritas, abiertas: () => abiertas };
}

/** La fila abierta como la lee `filaAbierta`. */
export const filaDe = (estado: string, cambios: Record<string, unknown> = {}) => ({
  id: uuidDe("a"), estado, permisoSobre: null, cuentaId: "7", cuentaUsuario: "Cuenta_Inventada", ...cambios,
});
