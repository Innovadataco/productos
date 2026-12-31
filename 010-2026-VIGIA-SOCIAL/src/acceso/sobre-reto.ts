import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { leerConfiguracionDeAcceso } from "@/config/acceso";
import { bytesDeBase64url } from "./forma";

/**
 * El reto viaja firmado en su cookie y no se guarda al pedirlo (§3.1): `base64url(datos).base64url(HMAC-SHA256)`.
 * Que se use una sola vez lo garantiza la base al gastarlo, no este archivo.
 */
export const VIDA_DEL_RETO_MS = 5 * 60 * 1000;
const BYTES_DE_RETO = 32;
const BYTES_DE_FIRMA = 32;
const BYTES_DE_LLAVE = 32;
/** Con el RP ID más largo posible un sobre no llega a 900 caracteres. */
const LARGO_MAXIMO_DE_SOBRE = 1024;

type DeRegistro = Readonly<{ proposito: "registro"; enlace: Buffer; identificador: Buffer }>;
type DeEntrada = Readonly<{ proposito: "entrada" }>;
type Comun = Readonly<{ reto: Buffer; venceEn: Date; rpId: string }>;
export type Proposito = "registro" | "entrada";
export type RetoDe<P extends Proposito> = Comun & Extract<DeRegistro | DeEntrada, { proposito: P }>;

type Datos = { r: string; v: number; d: string } & ({ p: "registro"; e: string; i: string } | { p: "entrada" });
type Abierto = Comun & (DeRegistro | DeEntrada);

type Firmar = (texto: string) => Buffer;
const DONDE = Symbol.for("vigia.acceso.llave-del-reto");

/**
 * Una llave al azar por proceso. En el global queda la función que firma y no los bytes, que no se pueden leer ni
 * registrar desde fuera; ahí, porque Next puede cargar este módulo más de una vez. Un reinicio invalida los retos en curso.
 */
function firmador(): Firmar {
  const puesto = Reflect.get(globalThis, DONDE) as Firmar | undefined;
  if (puesto) return puesto;
  const llave = randomBytes(BYTES_DE_LLAVE);
  const firmar: Firmar = (texto) => createHmac("sha256", llave).update(texto, "utf8").digest();
  // Sin más opciones: no se puede reemplazar, borrar ni listar.
  Object.defineProperty(globalThis, DONDE, { value: firmar });
  return firmar;
}

function rpIdActivo(): string | null {
  try {
    const configuracion = leerConfiguracionDeAcceso(process.env);
    return configuracion.estado === "lista" ? configuracion.rpId : null;
  } catch {
    return null;
  }
}

/** Sella un reto nuevo para el RP ID activo. Lanza sin configuración: quien llama responde 503 antes. */
export function sellarReto(
  contenido: DeEntrada | DeRegistro,
  ahora: number = Date.now(),
): Readonly<{ sobre: string; reto: Buffer; venceEn: Date }> {
  const rpId = rpIdActivo();
  if (rpId === null) throw new Error("no hay configuración de acceso: no se puede sellar un reto");
  const reto = randomBytes(BYTES_DE_RETO);
  const vence = ahora + VIDA_DEL_RETO_MS;
  const comun = { r: reto.toString("base64url"), v: vence, d: rpId };
  const datos: Datos =
    contenido.proposito === "registro"
      ? {
          p: "registro",
          ...comun,
          e: contenido.enlace.toString("base64url"),
          i: contenido.identificador.toString("base64url"),
        }
      : { p: "entrada", ...comun };
  const cuerpo = Buffer.from(JSON.stringify(datos), "utf8").toString("base64url");
  return Object.freeze({ sobre: `${cuerpo}.${firmador()(cuerpo).toString("base64url")}`, reto, venceEn: new Date(vence) });
}

/** Los datos, solo si la firma es de este proceso. La firma se compara en tiempo constante. */
function datosFirmados(sobre: string): Datos | null {
  const [cuerpo, firma, ...sobra] = sobre.split(".");
  const recibida = bytesDeBase64url(firma, LARGO_MAXIMO_DE_SOBRE);
  if (!cuerpo || sobra.length > 0 || recibida?.length !== BYTES_DE_FIRMA) return null;
  if (!timingSafeEqual(recibida, firmador()(cuerpo))) return null;
  // Firmado aquí: su forma es la que escribió `sellarReto`.
  return JSON.parse(Buffer.from(cuerpo, "base64url").toString("utf8")) as Datos;
}

function abiertoDe(datos: Datos): Abierto {
  const bytes = (texto: string) => Buffer.from(texto, "base64url");
  const comun = { reto: bytes(datos.r), venceEn: new Date(datos.v), rpId: datos.d };
  return datos.p === "registro"
    ? { proposito: "registro", ...comun, enlace: bytes(datos.e), identificador: bytes(datos.i) }
    : { proposito: "entrada", ...comun };
}

function esDe<P extends Proposito>(abierto: Abierto, proposito: P): abierto is RetoDe<P> {
  return abierto.proposito === proposito;
}

/** El reto si el sobre es auténtico, de este propósito, sin vencer y del RP ID activo; si no, null. */
export function abrirReto<P extends Proposito>(
  sobre: string | null,
  proposito: P,
  ahora: number = Date.now(),
): RetoDe<P> | null {
  if (typeof sobre !== "string" || sobre.length > LARGO_MAXIMO_DE_SOBRE) return null;
  const datos = datosFirmados(sobre);
  if (!datos || ahora >= datos.v || datos.d !== rpIdActivo()) return null;
  const abierto = abiertoDe(datos);
  // Congelar antes y por separado: el tipo que devuelve `freeze` pierde la unión.
  Object.freeze(abierto);
  return esDe(abierto, proposito) ? abierto : null;
}
