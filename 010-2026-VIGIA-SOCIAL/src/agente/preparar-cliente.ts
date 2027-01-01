/**
 * Lo que hace falta para clasificar las menciones de un cliente: su llave, su lista de temas, a quién se vigila y el
 * texto con su contexto. Lo descifrado vive solo en memoria y fuera de la transacción.
 */
import type { LlaveroVigente } from "@/agente/vigilante-de-clave";
import { anotarSinCaer } from "@/agente/ciclo";
import { leerLlave } from "@/cifrado/llave-vigente";
import type { Apertura, MencionTomada, PrepararCliente } from "@/analisis/cola";
import { abrirPersona, leerPersona, type CuentaConectada, type PersonaGuardada } from "@/analisis/persona";
import { abrirLlaveCliente } from "@/cifrado/llave-cliente";
import { nombraA } from "@/clasificador/nombres";
import { crearTemas } from "@/clasificador/temas";
import type { Transaccion } from "@/db/con-cliente";
import type { EnTransaccion } from "@/gasto/transaccion";
import { crearContadorEnMemoria } from "@/ia/contador";
import type { Proveedor } from "@/ia/contrato";
import { abrirCifradorDeCliente, type CifradorDeCliente } from "@/lectura/cifrar-publicacion";
import { ErrorMostrable } from "@/errores";
import { leerParametro } from "@/parametros/leer";
import type { Registro } from "@/registro/log";

/** La cuenta de X del cliente de la transacción; nula si hoy no hay ninguna conectada. */
export type LeerCuenta = (tx: Transaccion) => Promise<CuentaConectada | null>;

export interface DepsPreparador {
  enCliente(cliente: string): EnTransaccion;
  readonly cuentaConectada: LeerCuenta;
  /** Solo las versiones comprobadas; se pide en cada cliente. */
  llavero(): LlaveroVigente;
  /** El local, que no cuesta: el contador es en memoria y solo admite costo cero. */
  readonly proveedor: Proveedor;
  readonly registro: Registro;
  readonly entorno?: Readonly<Record<string, string | undefined>>;
}

/** Cada carga de nombres estrena id. */
const selloDe = (persona: PersonaGuardada, cuenta: CuentaConectada): string =>
  [persona.id, cuenta.xId, cuenta.usuario].join(":");

/** Nulo si faltan los nombres o la cuenta. Que sean el uno para la otra lo mira `abrirPersona`. */
async function leerVigilada(tx: Transaccion, cuentaConectada: LeerCuenta) {
  const persona = await leerPersona(tx);
  const cuenta = await cuentaConectada(tx);
  if (!persona || !cuenta) return null;
  return { persona, cuenta, sello: selloDe(persona, cuenta) };
}

export const leerSelloCon = (cuentaConectada: LeerCuenta) => async (tx: Transaccion): Promise<string | null> =>
  (await leerVigilada(tx, cuentaConectada))?.sello ?? null;

interface Cifrado {
  readonly id: string;
  readonly texto: unknown;
}

interface SobreDeMencion extends Cifrado {
  readonly tipo: string;
  /** La publicación del cliente a la que responde, si está guardada. */
  readonly propia: Cifrado | null;
}

/** Nulo si la publicación ya no está. */
export async function leerSobre(tx: Transaccion, publicacionId: string): Promise<SobreDeMencion | null> {
  const [f] = await tx.$queryRaw<Array<{ tipo: string; texto: unknown; propia: string | null; propia_texto: unknown }>>`
    SELECT p.tipo, p.texto_sobre AS texto, o.id::text AS propia, o.texto_sobre AS propia_texto
    FROM publicacion p LEFT JOIN publicacion o ON o.cliente_id = p.cliente_id AND o.x_id = p.responde_a_x_id
      AND o.origen = 'propia' AND o.texto_sobre IS NOT NULL
    WHERE p.id = ${publicacionId}::text::uuid AND p.origen = 'mencion'`;
  if (!f) return null;
  return { id: publicacionId, tipo: f.tipo, texto: f.texto, propia: f.propia ? { id: f.propia, texto: f.propia_texto } : null };
}

/** Nulo si no se descifra: el motivo no se distingue, y el error podría traer algo del dato. */
function descifrar(cifrador: CifradorDeCliente, { id, texto }: Cifrado): string | null {
  try {
    return cifrador.descifrarTexto(id, texto);
  } catch {
    return null;
  }
}

/** Los dos tipos que dependen de otra publicación; de una cita, X no entrega cuál. */
const CON_CONTEXTO: ReadonlySet<string> = new Set(["respuesta", "cita"]);

function abrirMencion(cifrador: CifradorDeCliente, sobre: SobreDeMencion | null, alPerderContexto: () => void): Apertura {
  const texto = sobre && descifrar(cifrador, sobre);
  if (!sobre || texto === null) return { estado: "ilegible" };
  if (!CON_CONTEXTO.has(sobre.tipo)) return { estado: "abierta", mencion: { texto }, contexto: "no_aplica" };
  const propia = sobre.propia && descifrar(cifrador, sobre.propia);
  if (propia === null) {
    if (sobre.propia) alPerderContexto();
    return { estado: "abierta", mencion: { texto }, contexto: "sin_contexto" };
  }
  const contexto = { tipo: "respuesta", autor: "la_persona", texto: propia } as const;
  return { estado: "abierta", mencion: { texto, contexto }, contexto: "propia" };
}

export function crearPreparador(d: DepsPreparador): PrepararCliente {
  return async (clienteId) => {
    const guardado = await d.enCliente(clienteId)(async (tx) => {
      const temas = (await leerParametro(tx, "temas", d.entorno)).valor;
      const vigilada = temas && (await leerVigilada(tx, d.cuentaConectada));
      return vigilada ? { ...vigilada, temas, llave: await leerLlave(tx) } : null;
    });
    if (!guardado) return null;
    const { version, sobre } = guardado.llave;
    const llavero = d.llavero();
    const llave = abrirLlaveCliente(clienteId, version, sobre, llavero);
    const persona = abrirPersona(guardado.persona, { clienteId, version, llave }, guardado.cuenta);
    if (!persona) return null;
    // El tema va en las instrucciones al modelo y se guarda en claro con cada resultado: no puede llevar un nombre.
    if (guardado.temas.some((tema) => nombraA(tema, persona))) {
      throw new ErrorMostrable("Un tema nombra a la persona vigilada: no se clasifica hasta corregir la lista.");
    }
    const cifrador = abrirCifradorDeCliente({ clienteId, version, sobre, llavero });
    const alPerderContexto = () =>
      anotarSinCaer("no se descifra el contexto", () =>
        d.registro.warn("no se descifra la publicación propia a la que responde", { ciclo: "clasificar", cliente: clienteId }),
      );
    return {
      sello: guardado.sello,
      clasificador: {
        proveedor: d.proveedor, persona, temas: crearTemas(guardado.temas), contador: crearContadorEnMemoria({ gasto: 0 }),
      },
      abrir: async (tomada: MencionTomada) => abrirMencion(cifrador, tomada.sobre as SobreDeMencion | null, alPerderContexto),
    };
  };
}
