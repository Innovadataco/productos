/**
 * A quién se vigila: nombres y cuentas adicionales, cifrados con la llave del cliente y atados a la fila. Se cargan para
 * una cuenta de X concreta y valen solo mientras sea esa la conectada.
 */
import { randomUUID } from "node:crypto";
import { cifrarDato, descifrarDato, type LugarDelDato } from "@/cifrado/llave-cliente";
import type { Persona } from "@/clasificador/nombres";
import type { Transaccion } from "@/db/con-cliente";
import { ErrorMostrable } from "@/errores";

export interface LlaveAbierta {
  readonly clienteId: string;
  readonly version: number;
  readonly llave: Buffer;
}

export interface PersonaGuardada {
  readonly id: string;
  readonly cuentaXId: string;
  readonly llaveVersion: number;
  readonly sobre: unknown;
}

export interface CuentaConectada {
  readonly xId: string;
  readonly usuario: string;
}

export interface CargaDePersona {
  readonly llave: LlaveAbierta;
  readonly cuentaXId: string;
  readonly autorId: string;
  /** `cuentas`: solo las adicionales; la conectada se agrega al leer. */
  readonly persona: Persona;
}

const lugar = (clienteId: string, version: number, filaId: string): LugarDelDato => ({
  clienteId, version, tabla: "persona_vigilada", campo: "sobre", filaId,
});

const MAXIMO_POR_LISTA = 20;
const LARGO_MAXIMO = 80;
const letrasDe = (texto: string) => texto.match(/[\p{L}\p{N}]/gu)?.length ?? 0;

/** De solo signos no sale con qué tapar nada. */
const esLista = (valor: unknown, letrasMinimas: number): valor is string[] =>
  Array.isArray(valor) && valor.length <= MAXIMO_POR_LISTA
  && valor.every((v) => typeof v === "string" && v.length <= LARGO_MAXIMO && letrasDe(v) >= letrasMinimas);

/** Sin nombres no se clasifica: el texto llegaría al modelo con el nombre en claro. */
function exigirPersona(valor: unknown): Persona {
  const { alias, cuentas } = (valor ?? {}) as { alias?: unknown; cuentas?: unknown };
  if (!esLista(alias, 2) || alias.length === 0 || !esLista(cuentas, 1)) {
    throw new ErrorMostrable(
      `La persona vigilada lleva de 1 a ${MAXIMO_POR_LISTA} nombres de dos letras o más y hasta ${MAXIMO_POR_LISTA} ` +
        `cuentas, cada uno de ${LARGO_MAXIMO} caracteres como mucho.`,
    );
  }
  return Object.freeze({ alias: Object.freeze([...alias]), cuentas: Object.freeze([...cuentas]) });
}

export async function leerPersona(tx: Transaccion): Promise<PersonaGuardada | null> {
  const [fila] = await tx.$queryRaw<PersonaGuardada[]>`
    SELECT id::text AS id, cuenta_x_id AS "cuentaXId", llave_version AS "llaveVersion", sobre FROM persona_vigilada
    WHERE cliente_id = vs010_cliente_actual()`;
  return fila ?? null;
}

/** Nula si se cargó para otra cuenta. Va fuera de la transacción. */
export function abrirPersona(guardada: PersonaGuardada, llave: LlaveAbierta, conectada: CuentaConectada): Persona | null {
  if (guardada.cuentaXId !== conectada.xId) return null;
  const claro = descifrarDato(guardada.sobre, lugar(llave.clienteId, guardada.llaveVersion, guardada.id), llave.llave);
  const { alias, cuentas } = exigirPersona(JSON.parse(claro));
  return Object.freeze({ alias, cuentas: Object.freeze([conectada.usuario, ...cuentas]) });
}

/** La carga un comando de IDC, con el rol migrador: reemplaza la que haya. Devuelve la versión. */
export async function guardarPersona(tx: Transaccion, { llave, cuentaXId, autorId, persona }: CargaDePersona): Promise<number> {
  const { clienteId, version: llaveVersion } = llave;
  const claro = JSON.stringify(exigirPersona(persona));
  // O la baja espera a esta transacción y borra lo recién escrito, o aquí ya no hay cliente activo.
  const activo = await tx.$queryRaw<unknown[]>`
    SELECT 1 FROM cliente WHERE id = ${clienteId}::text::uuid AND estado = 'activo' FOR NO KEY UPDATE`;
  if (activo.length !== 1) throw new ErrorMostrable("El cliente no existe o no está activo.");
  const [previa] = await tx.$queryRaw<Array<{ version: number }>>`
    DELETE FROM persona_vigilada WHERE cliente_id = ${clienteId}::text::uuid RETURNING version`;
  const version = (previa?.version ?? 0) + 1;
  const id = randomUUID();
  const sobre = JSON.stringify(cifrarDato(claro, lugar(clienteId, llaveVersion, id), llave.llave));
  await tx.$executeRaw`
    INSERT INTO persona_vigilada (id, cliente_id, cuenta_x_id, version, sobre, llave_version, autor_id)
    VALUES (${id}::text::uuid, ${clienteId}::text::uuid, ${cuentaXId}, ${version}::int, ${sobre}::text::jsonb,
      ${llaveVersion}::int, ${autorId}::text::uuid)`;
  return version;
}
