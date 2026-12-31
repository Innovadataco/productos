import "server-only";
import { createHmac } from "node:crypto";
import { completarRegistro, mirarEnlaceEnBase } from "@/db/ingreso";
import { huellaDeToken, nuevoTokenConHuella } from "@/sesion/token";
import type {
  CuerpoEmpezarRegistro,
  CuerpoMirarEnlace,
  CuerpoTerminarRegistro,
  PedidoTerminarRegistro,
} from "./contrato";
import { borrarCookieDeReto, cookieDeReto, cookieDeSesion, leerCookieDeReto } from "./cookies";
import { cupoDeRegistro } from "./cupo";
import { registrarFallo, type Motivo } from "./fallos";
import { leerPedidoConCodigo, leerPedidoTerminarRegistro } from "./forma";
import type { PedidoDePost } from "./pedido";
import type { Resultado } from "./resultado";
import { cerrarSesionReemplazada } from "./sesion";
import { abrirReto, sellarReto, type RetoDe } from "./sobre-reto";
import { huellaDeReto, sinBase, tramitar, type Entorno } from "./tramite";
import { opcionesDeRegistro, verificarRegistro } from "./webauthn";

/**
 * Registro con un enlace (§1.3). El enlace solo se gasta al completar, en la base. Un enlace vencido, usado,
 * reemplazado o inventado responde exactamente lo mismo en las tres funciones.
 */
const operacion = "registro";
/** Separa este uso del código de cualquier otro. Cambiarla cambia el identificador de los enlaces vivos. */
const ETIQUETA_DE_IDENTIFICADOR = "vigia:identificador-de-usuario:v1";

type Estado = CuerpoTerminarRegistro["estado"];

const conEstado = <C>(cuerpo: C, cookies: readonly string[] = []): Resultado<C> => ({ codigo: 200, cuerpo, cookies });

/** La forma ya se comprobó: un código de 32 bytes siempre tiene huella. */
const huellaDeEnlace = (codigo: string): Buffer => huellaDeToken(codigo)!;

/**
 * El identificador de quien todavía no tiene llaves: 32 bytes, siempre los mismos para el mismo enlace. Si el equipo ya
 * creó la llave y el servidor la rechazó (reto vencido, otra pestaña), al repetir pide reemplazarla y no dejar dos. La
 * llave del HMAC es el código, que no está en la base (solo su SHA-256): con el identificador no se encuentra el enlace.
 * No usa la llave del reto, que cambia en cada reinicio.
 */
function identificadorDelEnlace(codigo: string): Buffer {
  return createHmac("sha256", codigo).update(ETIQUETA_DE_IDENTIFICADOR).digest();
}

type NoSirve = { estado: "no_sirve" };

async function noSirve(cookies: readonly string[] = []): Promise<Resultado<NoSirve>> {
  await registrarFallo({ operacion, motivo: "enlace" });
  return conEstado<NoSirve>({ estado: "no_sirve" }, cookies);
}

export function mirarEnlace(p: PedidoDePost): Promise<Resultado<CuerpoMirarEnlace>> {
  return tramitar(p, {
    operacion,
    leer: leerPedidoConCodigo,
    cupo: cupoDeRegistro,
    hacer: async ({ codigo }, { webauthn }) => {
      const mirado = await mirarEnlaceEnBase(huellaDeEnlace(codigo), webauthn.rpId);
      if (mirado.estado === "fallo") return sinBase(operacion, mirado.motivo);
      if (mirado.estado === "rechazo" || !mirado.valor) return noSirve();
      return conEstado<CuerpoMirarEnlace>({ estado: "sirve" });
    },
  });
}

export function empezarRegistro(p: PedidoDePost): Promise<Resultado<CuerpoEmpezarRegistro>> {
  return tramitar(p, {
    operacion,
    leer: leerPedidoConCodigo,
    cupo: cupoDeRegistro,
    hacer: async ({ codigo }, { webauthn }) => {
      const enlace = huellaDeEnlace(codigo);
      const mirado = await mirarEnlaceEnBase(enlace, webauthn.rpId);
      if (mirado.estado === "fallo") return sinBase(operacion, mirado.motivo);
      if (mirado.estado === "rechazo" || !mirado.valor) return noSirve();
      const identificador = mirado.valor.identificador ?? identificadorDelEnlace(codigo);
      const { sobre, reto } = sellarReto({ proposito: "registro", enlace, identificador });
      const hechas = await opcionesDeRegistro(webauthn, reto, identificador, mirado.valor.excluidas);
      if (!hechas.ok) return sinBase(operacion, hechas.motivo);
      return conEstado<CuerpoEmpezarRegistro>({ estado: "listo", opciones: hechas.opciones }, [cookieDeReto(sobre)]);
    },
  });
}

/** Terminar siempre borra la cookie del reto. */
const terminado = (estado: Estado, ...cookies: string[]): Resultado<CuerpoTerminarRegistro> =>
  conEstado<CuerpoTerminarRegistro>({ estado }, [borrarCookieDeReto(), ...cookies]);

/** Un intento fallido sobre un enlace que la base ya dijo que existe: se anota en él. */
async function fallido(motivo: Motivo, enlace: Buffer, senal: AbortSignal, estado: Estado = "fallo") {
  await registrarFallo({ operacion, motivo }, { enlace }, senal);
  return terminado(estado);
}

async function completar(
  { equipo, respuesta }: PedidoTerminarRegistro,
  { reto, venceEn, enlace, identificador }: RetoDe<"registro">,
  { webauthn, duracion }: Entorno,
  { cookies, senal }: Readonly<{ cookies: string | null; senal: AbortSignal }>,
): Promise<Resultado<CuerpoTerminarRegistro>> {
  const mirado = await mirarEnlaceEnBase(enlace, webauthn.rpId);
  if (mirado.estado === "fallo") return sinBase(operacion, mirado.motivo);
  if (mirado.estado === "rechazo" || !mirado.valor) return noSirve([borrarCookieDeReto()]);

  const verificado = await verificarRegistro(webauthn, reto, respuesta);
  if (!verificado.ok) {
    const estado = verificado.motivo === "equipo_no_sirve" ? "equipo_no_sirve" : "fallo";
    return fallido(verificado.motivo, enlace, senal, estado);
  }

  const { token, huella } = nuevoTokenConHuella();
  const datos = {
    ...verificado.llave,
    ...duracion,
    enlace,
    reto: huellaDeReto(reto),
    retoVence: venceEn,
    identificador,
    rpId: webauthn.rpId,
    equipo,
    sesion: huella,
  };
  const hecho = await completarRegistro(datos, undefined, senal);
  if (hecho.estado === "fallo") return sinBase(operacion, hecho.motivo);
  if (hecho.estado === "hecho") {
    cerrarSesionReemplazada(cookies, senal);
    return terminado("registrado", cookieDeSesion(token, hecho.valor));
  }
  // La base no dice por qué rechaza: se vuelve a mirar para no llamar fallo a un enlace que otro acaba de gastar.
  const despues = await mirarEnlaceEnBase(enlace, webauthn.rpId);
  if (despues.estado === "fallo") return sinBase(operacion, despues.motivo);
  if (despues.estado === "rechazo" || !despues.valor) return noSirve([borrarCookieDeReto()]);
  return fallido("otro", enlace, senal);
}

export function terminarRegistro(p: PedidoDePost): Promise<Resultado<CuerpoTerminarRegistro>> {
  return tramitar(p, {
    operacion,
    leer: leerPedidoTerminarRegistro,
    cupo: cupoDeRegistro,
    hacer: async (pedido, entorno, senal) => {
      const reto = abrirReto(leerCookieDeReto(p.cookies), "registro");
      if (reto) return completar(pedido, reto, entorno, { cookies: p.cookies, senal });
      await registrarFallo({ operacion, motivo: "reto" });
      return terminado("fallo");
    },
  });
}
