/**
 * El retorno de X. El `state` se gasta antes de canjear y el canje queda escrito antes de enviarlo. Lo que se
 * canjeó y no se pudo guardar se retira con lo que hay en memoria. Devuelve el aviso, o `null` si salió bien.
 */
import { comprobarRetorno } from "@/x/autorizar";
import { ErrorXAutorizacionRechazada } from "@/x/errores";
import { canjear, type Autorizacion } from "@/x/oauth";
import { Secreto } from "@/x/secreto";
import type { AppX } from "@/x/transporte";
import type { IntentoTomado, PermisoCifrado } from "./almacen";
import { ajustesOAuth, claseDe, retirarTokens } from "./comun";
import type { AvisoRetorno } from "./contrato";
import type { DepsWeb } from "./deps";
import { trasCanje, type Cierre } from "./desenlace";
import { huellaDeSesionParaX, huellaDeState } from "./huellas";

type Retorno = { readonly codigo: Secreto } | { readonly aviso: "denegada" | "fallo" };

const anotar = (d: DepsWeb, mensaje: string, error: unknown): void =>
  d.registro.warn(mensaje, { error: claseDe(error) });

function leerRetorno(p: URLSearchParams, state: string): Retorno {
  try {
    return { codigo: comprobarRetorno(p, new Secreto(state)) };
  } catch (error) {
    if (!(error instanceof ErrorXAutorizacionRechazada)) throw error;
    return { aviso: error.motivo === "denegada" ? "denegada" : "fallo" };
  }
}

/** Si no se puede cerrar, el canje vence solo y queda a revisar. */
async function cerrar(d: DepsWeb, id: string, cierre: Cierre): Promise<void> {
  try {
    await d.almacen.cerrarCanje(id, cierre);
  } catch (error) {
    anotar(d, "no se pudo cerrar el canje de X", error);
  }
}

async function guardar(d: DepsWeb, app: AppX, id: string, a: Autorizacion): Promise<AvisoRetorno | null> {
  let aviso: AvisoRetorno = "fallo";
  try {
    // La sesión pudo cerrarse o cambiar de cliente mientras X contestaba.
    if (!(await d.sesion.sigue())) aviso = "sin_sesion";
    else {
      const permiso: PermisoCifrado = {
        sobre: d.cifrador.cifrarPermiso(id, a),
        llaveVersion: d.cifrador.version,
        accesoVenceEn: a.venceEn,
        permisos: a.permisos,
      };
      if (await d.almacen.guardarCanje(id, permiso)) return null;
    }
  } catch (error) {
    anotar(d, "no se pudo guardar el permiso de X", error);
  }
  const retirados = await retirarTokens(d, app, a);
  await cerrar(d, id, { motivo: "canje_incompleto", revisarEnX: !retirados });
  return aviso;
}

async function canjearYGuardar(d: DepsWeb, app: AppX, tomado: IntentoTomado, codigo: Secreto) {
  let verificador: Secreto;
  try {
    verificador = d.cifrador.abrirVerificador(tomado.id, tomado.verificadorSobre);
  } catch (error) {
    anotar(d, "no se pudo abrir el verificador", error);
    await cerrar(d, tomado.id, { motivo: "configuracion", revisarEnX: false });
    return "fallo";
  }
  let autorizacion: Autorizacion;
  try {
    autorizacion = await canjear(app, codigo, verificador, d.x, ajustesOAuth(d.ajustesX));
  } catch (error) {
    anotar(d, "X no completó el canje", error);
    await cerrar(d, tomado.id, trasCanje(error));
    return "fallo";
  }
  return guardar(d, app, tomado.id, autorizacion);
}

async function procesar(d: DepsWeb, p: URLSearchParams): Promise<AvisoRetorno | null> {
  const estados = p.getAll("state");
  const state = estados.length === 1 ? estados[0] : undefined;
  if (!state) return "no_vale";
  if (!(await d.sesion.sigue())) return "sin_sesion";
  if (!d.app) return "fallo";
  const retorno = leerRetorno(p, state);
  const huellas = { state: huellaDeState(state), sesion: huellaDeSesionParaX(d.sesion.token.revelar()) };
  const tomado = await d.almacen.tomarIntento(huellas, "codigo" in retorno);
  if (tomado === null) return "no_vale";
  if (tomado === "ocupada") return "ocupada";
  if ("aviso" in retorno) return retorno.aviso;
  return canjearYGuardar(d, d.app, tomado, retorno.codigo);
}

export async function volver(d: DepsWeb, p: URLSearchParams): Promise<AvisoRetorno | null> {
  try {
    return await procesar(d, p);
  } catch (error) {
    anotar(d, "falló el retorno de X", error);
    return "fallo";
  }
}
