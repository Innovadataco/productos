/**
 * Arma lo de cada pedido de las rutas que renuevan la sesión. Cada transacción pasa por `conSesion` y se niega si la
 * sesión ya es de otro usuario o de otro cliente. Del navegador solo entra un `id`, y las direcciones salen de
 * `VIGIA_ORIGEN`, nunca del pedido.
 */
import "server-only";
import { randomUUID } from "node:crypto";
import { leerPedidoVacio } from "@/acceso/forma";
import { origenPermitido } from "@/acceso/origen";
import { leerPedido } from "@/acceso/pedido";
import { NO_DISPONIBLE, ORIGEN_NO_PERMITIDO, PEDIDO_INVALIDO } from "@/acceso/rechazos";
import { responder } from "@/acceso/resultado";
import { entornoDeAcceso } from "@/acceso/tramite";
import { llaveSiHay } from "@/cifrado/llave-vigente";
import { leerEntorno } from "@/config/entorno";
import { conSesion, SesionInvalida, type ContextoDeSesion } from "@/db/con-sesion";
import { sigueEnLaSesion } from "@/db/sesion";
import type { EnTransaccion } from "@/gasto/transaccion";
import { crearRegistro } from "@/registro/log";
import { esStateDeAutorizacion } from "@/x/autorizar";
import { Secreto } from "@/x/secreto";
import { esUuid } from "@/validacion/uuid";
import { crearAlmacenWebBase } from "./almacen-web-base";
import { cifradorQueNoAbre } from "./cifrar-permiso";
import { appDeLaWeb, cifradorDeLaWeb, diaDeCicloDeLaWeb, faltaEnLaWeb } from "./configuracion-web";
import { confirmarConexion } from "./confirmar";
import { consultaDe } from "./consulta-del-pedido";
import {
  RUTA_CONEXION_X,
  type AvisoRetorno,
  type CuerpoConfirmarX,
  type CuerpoDeX,
  type CuerpoEmpezarX,
  type CuerpoRetirarX,
} from "./contrato";
import { cupoDeRetorno } from "./cupos";
import { crearDependenciasX } from "./dependencias-x";
import type { DepsPersona, DepsWeb } from "./deps";
import { empezar } from "./empezar";
import { desconectarConexion, rechazarConexion } from "./retirar-conexion";
import {
  anotarAveria,
  anotarPlazo,
  conSesionDelPedido,
  esSinSesion,
  tokenDeLaCookie,
} from "./servidor-comun";
import { AJUSTES_CONEXION } from "./tipos";
import { volver } from "./volver";

const registro = crearRegistro({ nivel: leerEntorno(process.env).nivelLog });

function puerta(token: string, de: ContextoDeSesion): EnTransaccion {
  return (fn) =>
    conSesion(token, async (tx, ahora) => {
      if (ahora.usuarioId !== de.usuarioId || ahora.clienteId !== de.clienteId) throw new SesionInvalida();
      return fn(tx);
    });
}

function depsDePersona(token: string, contexto: ContextoDeSesion): DepsPersona {
  const enTransaccion = puerta(token, contexto);
  const almacen = crearAlmacenWebBase({
    clienteId: contexto.clienteId,
    ahora: () => new Date(),
    ajustes: AJUSTES_CONEXION,
    enTransaccion,
    sesionViva: (tx) => sigueEnLaSesion(tx, token, contexto),
  });
  const sigue = async (): Promise<boolean> => {
    try {
      await enTransaccion(async () => undefined);
      return true;
    } catch (error) {
      if (esSinSesion(error)) return false;
      throw error;
    }
  };
  return { almacen, sesion: { clienteId: contexto.clienteId, token: new Secreto(token), sigue } };
}

const persona = async (token: string): Promise<DepsPersona> =>
  depsDePersona(token, await conSesion(token, async (_tx, contexto) => contexto));

/** Sin llave que abra no se llama a X: sin la app, «empezar» dice que falta configurar y el retorno no gasta nada. */
async function depsDeX(token: string, origen: string): Promise<DepsWeb> {
  const { contexto, llave } = await conSesion(token, async (tx, de) => ({ contexto: de, llave: await llaveSiHay(tx) }));
  const cifrador = cifradorDeLaWeb(contexto.clienteId, llave, process.env);
  const deLaApp = appDeLaWeb(process.env, origen);
  const diaDeCiclo = diaDeCicloDeLaWeb(process.env);
  const hay = { cifrador: cifrador !== null, app: deLaApp !== null, dia: diaDeCiclo !== undefined };
  const falta = faltaEnLaWeb(process.env, hay);
  if (falta.length > 0) registro.warn("conexión con X sin configurar en la web", { falta: falta.join(", ") });
  return {
    ...depsDePersona(token, contexto),
    cifrador: cifrador ?? cifradorQueNoAbre(contexto.clienteId),
    app: cifrador && deLaApp,
    diaDeCiclo,
    x: crearDependenciasX(),
    nuevoId: randomUUID,
    registro,
  };
}

/** El orden de siempre: configuración (503), origen (403), forma (400), cupo (429) y sesión. */
async function atenderPost<P>(
  request: Request,
  leer: (cuerpo: unknown) => P | null,
  hacer: (token: string, pedido: P, origen: string) => Promise<CuerpoDeX>,
): Promise<Response> {
  const recibido = await leerPedido(request);
  const entorno = entornoDeAcceso();
  if (!entorno) return responder(NO_DISPONIBLE);
  if (!origenPermitido(recibido.origen)) return responder(ORIGEN_NO_PERMITIDO);
  const pedido = leer(recibido.cuerpo);
  if (pedido === null) return responder(PEDIDO_INVALIDO);
  return conSesionDelPedido(recibido.cookies, (token) => hacer(token, pedido, entorno.webauthn.origen));
}

function leerId(cuerpo: unknown): string | null {
  const id = (cuerpo as { readonly id?: unknown } | null | undefined)?.id;
  return esUuid(id) ? id : null;
}

export const postEmpezar = (request: Request): Promise<Response> =>
  atenderPost(request, leerPedidoVacio, async (token, _pedido, origen): Promise<CuerpoEmpezarX> =>
    empezar(await depsDeX(token, origen)),
  );

const sobreUna =
  <C extends CuerpoConfirmarX | CuerpoRetirarX>(caso: (d: DepsPersona, id: string) => Promise<C>) =>
  (request: Request): Promise<Response> =>
    atenderPost(request, leerId, async (token, id) => caso(await persona(token), id));

export const postConfirmar = sobreUna(confirmarConexion);
export const postRechazar = sobreUna(rechazarConexion);
export const postRetirar = sobreUna(desconectarConexion);

/** La dirección del retorno lleva el código: ni se guarda en caché ni viaja como referente. */
const CABECERAS_DEL_RETORNO = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } as const;

function conCabecerasDelRetorno(respuesta: Response): Response {
  for (const [nombre, valor] of Object.entries(CABECERAS_DEL_RETORNO)) respuesta.headers.set(nombre, valor);
  return respuesta;
}

/** No lanza: lo que falle acaba en un aviso de la lista cerrada. */
async function avisoDelRetorno(request: Request, origen: string): Promise<AvisoRetorno | null> {
  const token = tokenDeLaCookie(request.headers.get("cookie"));
  if (token === null) return "sin_sesion";
  try {
    return await volver(await depsDeX(token, origen), consultaDe(request));
  } catch (error) {
    if (esSinSesion(error)) return "sin_sesion";
    anotarAveria(error);
    return "fallo";
  }
}

/** Exactamente uno y con la forma que genera «empezar»: lo demás no llega a la sesión ni a la base. */
function tieneUnState(request: Request): boolean {
  const [state, ...otros] = consultaDe(request).getAll("state");
  return state !== undefined && otros.length === 0 && esStateDeAutorizacion(state);
}

async function atenderRetorno(request: Request, origen: string): Promise<AvisoRetorno | null> {
  const turno = await cupoDeRetorno(() => avisoDelRetorno(request, origen));
  if (turno.estado === "hecho") return turno.valor;
  if (turno.estado === "ocupado") return "fallo";
  anotarPlazo();
  return null;
}

/**
 * Llega desde X, sin `Origin`: lo protegen el `state` de un solo uso y la sesión. Pasado el plazo va sin aviso,
 * porque el canje sigue y decir que falló podría ser falso. «ocupada» significa otra conexión abierta, así que sin
 * cupo se dice «fallo».
 */
export async function getRetorno(request: Request): Promise<Response> {
  const entorno = entornoDeAcceso();
  if (!entorno) return conCabecerasDelRetorno(responder(NO_DISPONIBLE));
  const { origen } = entorno.webauthn;
  const aviso = tieneUnState(request) ? await atenderRetorno(request, origen) : "no_vale";
  const destino = `${origen}${RUTA_CONEXION_X}${aviso ? `?aviso=${aviso}` : ""}`;
  return conCabecerasDelRetorno(new Response(null, { status: 303, headers: { Location: destino } }));
}

/** Sin esto, Next contestaría HEAD corriendo el GET, que gasta el intento. */
export const headRetorno = (): Response => conCabecerasDelRetorno(new Response(null, { status: 405 }));
