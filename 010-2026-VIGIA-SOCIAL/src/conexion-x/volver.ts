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
import { exigirVersionDeLlave } from "./cifrar-permiso";
import { ajustesOAuth, claseDe, conReintentos, exigirMismoCliente, ESPERAS_GUARDADO_MS, retirarTokens } from "./comun";
import type { AvisoRetorno } from "./contrato";
import type { DepsWeb } from "./deps";
import { trasCanje, type Cierre } from "./desenlace";
import { huellaDeSesionParaX, huellaDeState } from "./huellas";

// En una petición web hay alguien esperando: se prescinde de la espera larga.
const ESPERAS_CANJE_MS = ESPERAS_GUARDADO_MS.slice(0, 2);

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

/** Retira lo canjeado y, si la fila ya había quedado viva, la saca de «comprobando». */
async function descartar(d: DepsWeb, app: AppX, id: string, a: Autorizacion): Promise<void> {
  const confirmado = await retirarTokens(d, app, a);
  if (!confirmado) d.registro.warn("no consta que X haya retirado un canje sin guardar");
  // Ni con la palabra de X: aquí no se comprueba.
  await cerrar(d, id, { motivo: "canje_incompleto", revisarEnX: true });
  try {
    if (!(await d.almacen.pedirRetiro(id, "pedido"))) await d.almacen.pedirRetiro(id, "rechazada");
  } catch (error) {
    anotar(d, "no se pudo pedir el retiro de X", error);
  }
}

/** `null`: no se puede saber. */
async function comoQuedo(d: DepsWeb, id: string): Promise<"guardado" | "sin_guardar" | null> {
  try {
    // Por su id: la que se muestra puede ser otra (una por retirar anterior).
    const estado = await d.almacen.estadoDe(id);
    if (estado === null) return null;
    // Cerrada: el permiso no quedó, o ya se retiró; retirar otra vez es seguro.
    return estado === "canjeando" || estado === "cerrada" ? "sin_guardar" : "guardado";
  } catch (error) {
    anotar(d, "no se pudo comprobar el canje de X", error);
    return null;
  }
}

/** La sesión pudo cerrarse o cambiar de cliente mientras X contestaba o se reintentaba. */
async function guardar(d: DepsWeb, app: AppX, id: string, a: Autorizacion): Promise<AvisoRetorno | null> {
  const permiso: PermisoCifrado = {
    sobre: d.cifrador.cifrarPermiso(id, a),
    llaveVersion: d.cifrador.version,
    accesoVenceEn: a.venceEn,
    permisos: a.permisos,
  };
  const r = await conReintentos(
    d,
    ESPERAS_CANJE_MS,
    async () => {
      // Si lanza es la base fallando: se reintenta como el guardado.
      if (!(await d.sesion.sigue())) return "sin_sesion";
      try {
        return (await d.almacen.guardarCanje(id, permiso)) ? "guardado" : "fallo";
      } catch (error) {
        // Con la sesión cerrada la base ya no se abre: no serviría mirar cómo quedó, y el permiso se retira.
        if (!(await d.sesion.sigue())) return "sin_sesion";
        throw error;
      }
    },
    (error) => anotar(d, "no se pudo guardar el permiso de X", error),
  );
  if (r === "guardado") return null;
  const quedo = r ?? (await comoQuedo(d, id));
  if (quedo === "guardado") return null;
  if (quedo === null) {
    d.registro.warn("no se sabe si el permiso de X quedó guardado: no se retira; revisar en X");
    return "fallo";
  }
  await descartar(d, app, id, a);
  return quedo === "sin_sesion" ? "sin_sesion" : "fallo";
}

async function canjearYGuardar(d: DepsWeb, app: AppX, tomado: IntentoTomado, codigo: Secreto) {
  let verificador: Secreto;
  try {
    exigirVersionDeLlave(d.cifrador, tomado.llaveVersion);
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
  exigirMismoCliente(d.almacen, d.cifrador, d.sesion);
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
    // La puerta de la base se cierra con la sesión: eso no es una falla.
    return (await d.sesion.sigue().catch(() => true)) ? "fallo" : "sin_sesion";
  }
}
