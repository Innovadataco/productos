import "server-only";
import { completarEntrada, leerLlave, purgarCuentas } from "@/db/ingreso";
import { nuevoTokenConHuella } from "@/sesion/token";
import { registrarAveria } from "./averias";
import type { CuerpoEmpezarEntrada, CuerpoTerminarEntrada, PedidoTerminarEntrada } from "./contrato";
import { borrarCookieDeReto, cookieDeReto, cookieDeSesion, leerCookieDeReto } from "./cookies";
import { cupoDeEntrada } from "./cupo";
import { registrarFallo, type Conocido, type Motivo } from "./fallos";
import { leerPedidoTerminarEntrada, leerPedidoVacio } from "./forma";
import type { PedidoDePost } from "./pedido";
import type { Resultado } from "./resultado";
import { cerrarSesionReemplazada } from "./sesion";
import { abrirReto, sellarReto, type RetoDe } from "./sobre-reto";
import { huellaDeReto, sinBase, tramitar, type Entorno } from "./tramite";
import { opcionesDeEntrada, verificarEntrada } from "./webauthn";

/** Entrada con la llave (§1.3). Todo lo que falle da `fallo`, sin decir por qué. */
const operacion = "entrada";

/** No toca la base: por eso no ocupa cupo. */
export function empezarEntrada(p: PedidoDePost): Promise<Resultado<CuerpoEmpezarEntrada>> {
  return tramitar(p, {
    operacion,
    leer: leerPedidoVacio,
    hacer: async (_pedido, { webauthn }): Promise<Resultado<CuerpoEmpezarEntrada>> => {
      const { sobre, reto } = sellarReto({ proposito: "entrada" });
      const hechas = await opcionesDeEntrada(webauthn, reto);
      if (!hechas.ok) return sinBase(operacion, hechas.motivo);
      return { codigo: 200, cuerpo: { estado: "listo", opciones: hechas.opciones }, cookies: [cookieDeReto(sobre)] };
    },
  });
}

/** Terminar siempre borra la cookie del reto. */
const terminado = (estado: CuerpoTerminarEntrada["estado"], ...cookies: string[]): Resultado<CuerpoTerminarEntrada> => ({
  codigo: 200,
  cuerpo: { estado },
  cookies: [borrarCookieDeReto(), ...cookies],
});

/** `conocido` solo cuando la base ya dijo que esa llave existe. */
async function fallido(motivo: Motivo, conocido?: Conocido, senal?: AbortSignal) {
  await registrarFallo({ operacion, motivo }, conocido, senal);
  return terminado("fallo");
}

let purgando = false;

/**
 * Aparte de la entrada: ni la retiene ni la cambia. Una a la vez, hasta que la consulta termine de verdad (sus límites
 * son los de cualquier otra). Con el plazo de la operación vencido no se empieza.
 */
function purgarAparte(senal: AbortSignal): void {
  if (purgando || senal.aborted) return;
  purgando = true;
  // `purgarCuentas` no lanza.
  void purgarCuentas()
    .then((purga) => {
      if (purga.estado !== "hecho") registrarAveria("purga", purga.estado === "fallo" ? purga.motivo : "rechazo");
    })
    .finally(() => {
      purgando = false;
    });
}

async function completar(
  { respuesta }: PedidoTerminarEntrada,
  { reto, venceEn }: RetoDe<"entrada">,
  { webauthn, duracion }: Entorno,
  { cookies, senal }: Readonly<{ cookies: string | null; senal: AbortSignal }>,
): Promise<Resultado<CuerpoTerminarEntrada>> {
  const credencial = Buffer.from(respuesta.id, "base64url");
  const leida = await leerLlave(credencial, webauthn.rpId);
  if (leida.estado === "fallo") return sinBase(operacion, leida.motivo);
  // Sin llave no hay con qué verificar, y no se anota nada.
  if (leida.estado === "rechazo" || !leida.valor) return fallido("llave");

  const verificado = await verificarEntrada(webauthn, reto, respuesta, { ...leida.valor, credencial });
  if (!verificado.ok) return fallido(verificado.motivo, { credencial }, senal);

  const { token, huella } = nuevoTokenConHuella();
  const datos = {
    ...duracion,
    credencial,
    rpId: webauthn.rpId,
    reto: huellaDeReto(reto),
    retoVence: venceEn,
    contador: verificado.contador,
    sesion: huella,
  };
  const hecho = await completarEntrada(datos, undefined, senal);
  if (hecho.estado === "fallo") return sinBase(operacion, hecho.motivo);
  if (hecho.estado === "rechazo") return fallido("otro", { credencial }, senal);
  cerrarSesionReemplazada(cookies, senal);
  purgarAparte(senal);
  return terminado("entro", cookieDeSesion(token, hecho.valor));
}

export function terminarEntrada(p: PedidoDePost): Promise<Resultado<CuerpoTerminarEntrada>> {
  return tramitar(p, {
    operacion,
    leer: leerPedidoTerminarEntrada,
    cupo: cupoDeEntrada,
    hacer: async (pedido, entorno, senal) => {
      const reto = abrirReto(leerCookieDeReto(p.cookies), "entrada");
      return reto ? completar(pedido, reto, entorno, { cookies: p.cookies, senal }) : fallido("reto");
    },
  });
}
