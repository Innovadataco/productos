/**
 * La entrada contra las rutas de acceso. Los cuerpos son los de PLAN-E1-PR1b §1.1, escritos aquí mientras no exista
 * src/acceso/contrato. Nada de lo que llega se cree sin comprobar su forma, y solo pasa lo comprobado.
 */
import type { Falla, Respuesta, ServicioEntrada } from "../../pantallas/entrada/puertos";

/** La base corta a los 15 s. */
export const PLAZO_MS = 30_000;
const BASE = "/api/acceso";

type Objeto = Readonly<Record<string, unknown>>;
type Lector<C> = (cuerpo: Objeto) => C | null;

const esObjeto = (valor: unknown): valor is Objeto => typeof valor === "object" && valor !== null && !Array.isArray(valor);

const unoDe =
  <E extends string>(...estados: readonly E[]): Lector<{ estado: E }> =>
  (cuerpo) => {
    const estado = estados.find((e) => e === cuerpo.estado);
    return estado ? { estado } : null;
  };

const tieneReto = (o: Objeto) => typeof o.challenge === "string" && o.challenge !== "";
const sirveParaRegistrar = (o: Objeto) =>
  tieneReto(o) && esObjeto(o.rp) && esObjeto(o.user) && typeof o.user.id === "string" && Array.isArray(o.pubKeyCredParams);

const listo =
  (sirve: (opciones: Objeto) => boolean): Lector<{ estado: "listo"; opciones: object }> =>
  ({ estado, opciones }) =>
    estado === "listo" && esObjeto(opciones) && sirve(opciones) ? { estado, opciones } : null;

const opcionesDeRegistro = listo(sirveParaRegistrar);
const enlaceQueNoSirve = unoDe("no_sirve");

/** Un rechazo solo vale con el cuerpo que le toca a su código: el de un proxy no asegura nada. */
const RECHAZOS: Readonly<Record<number, readonly [estado: string, falla: Falla]>> = {
  400: ["pedido_invalido", "rechazado"],
  403: ["origen_no_permitido", "rechazado"],
  429: ["ocupado", "ocupado"],
  503: ["no_disponible", "no_disponible"],
};

async function leer<C>(respuesta: Response, lector: Lector<C>): Promise<Respuesta<C>> {
  const cuerpo: unknown = await respuesta.json();
  if (!esObjeto(cuerpo)) return { ok: false, falla: "ilegible" };
  if (respuesta.status === 200) {
    const bueno = lector(cuerpo);
    return bueno ? ({ ...bueno, ok: true } as Respuesta<C>) : { ok: false, falla: "ilegible" };
  }
  const rechazo = RECHAZOS[respuesta.status];
  return { ok: false, falla: rechazo && rechazo[0] === cuerpo.estado ? rechazo[1] : "ilegible" };
}

export function crearServicioHttp({ traer = (url, opciones) => fetch(url, opciones) }: { traer?: typeof fetch } = {}): ServicioEntrada {
  /** Sin `mode`: con él, o con un formulario, el navegador mandaría `Origin: null`. */
  async function enviar<C>(ruta: string, envia: object, lector: Lector<C>, senal: AbortSignal): Promise<Respuesta<C>> {
    const corte = new AbortController();
    const reloj = setTimeout(() => corte.abort(), PLAZO_MS);
    const cortar = () => {
      clearTimeout(reloj);
      corte.abort();
    };
    senal.addEventListener("abort", cortar);
    if (senal.aborted) cortar();
    let llego = false;
    try {
      const respuesta = await traer(`${BASE}/${ruta}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(envia),
        signal: corte.signal,
      });
      llego = true;
      return await leer(respuesta, lector);
    } catch {
      return { ok: false, falla: llego && !corte.signal.aborted ? "ilegible" : "sin_respuesta" };
    } finally {
      clearTimeout(reloj);
      senal.removeEventListener("abort", cortar);
    }
  }

  return {
    mirarEnlace: (codigo, senal) => enviar("enlace", { codigo }, unoDe("sirve", "no_sirve"), senal),
    empezarRegistro: (codigo, senal) =>
      enviar("registro/empezar", { codigo }, (c) => opcionesDeRegistro(c) ?? enlaceQueNoSirve(c), senal),
    terminarRegistro: (respuesta, equipo, senal) =>
      enviar("registro/terminar", { respuesta, equipo }, unoDe("registrado", "no_sirve", "equipo_no_sirve", "fallo"), senal),
    empezarEntrada: (senal) => enviar("entrada/empezar", {}, listo(tieneReto), senal),
    terminarEntrada: (respuesta, senal) => enviar("entrada/terminar", { respuesta }, unoDe("entro", "fallo"), senal),
    elegirCliente: (senal) =>
      enviar("cliente", {}, unoDe("elegido", "sin_cliente", "varios_clientes", "sin_sesion", "no_se_pudo"), senal),
    salir: (senal) => enviar("salir", {}, unoDe("fuera"), senal),
  };
}
