import type { Metadata } from "next";
import { esSoloLectura } from "@/auth/roles";
import { exigirSesion } from "@/auth/sesion";
import { db } from "@/lib/db";
import { leerConfigIa } from "@/ia/config/leer";
import { explicarHabilitado } from "@/operar/pantalla/explicar";
import { fechaEnBogota } from "@/precios/horario";
import { SinBase, esErrorDeBase, registrarFalloDeBase } from "../_comun/sin-base";
import { datosDeOperar } from "./datos";
import { cargarHoja } from "./hoja/cargar";
import { leerReintento } from "./hoja/reintento";
import type { EstadoHoja } from "./hoja/tipos-vista";
import { Operar } from "./Operar";
import type { VistaOperar } from "./tipos";

// Lee la base en cada visita: el portafolio, el plan, los cierres y los decretos cambian con cada carga.
export const dynamic = "force-dynamic";

/** Los parámetros de la URL: texto, lista (si se repite) o nada. */
type ConsultaOperar = Readonly<Record<string, string | readonly string[] | undefined>>;

export const metadata: Metadata = { title: "Informe para operar" };

/**
 * ¿Se ofrece «Explicar con IA»? Solo el dueño y con los dos interruptores (la ruta los vuelve a exigir en cada pedido). La
 * configuración es OPCIONAL para el informe: si no se puede leer (la base, una fila que no cuadra), el informe sale igual,
 * sin el botón, y al registro va solo el nombre del error.
 */
async function explicarOfrecido(soloLectura: boolean): Promise<boolean> {
  try {
    return explicarHabilitado(await leerConfigIa(db), soloLectura);
  } catch (error) {
    console.error(`[operar] la configuración de la IA no se pudo leer; sin «Explicar con IA» (${error instanceof Error ? error.name : "desconocido"})`);
    return false;
  }
}

/**
 * /operar (frente operar-informe, hito O1): el informe para el día de operar, calculado con el plan del dueño. Revalida
 * la sesión contra la base (D-014) ANTES de leer nada; sin sesión, `redirect` lanza y pasa. La familia lo ve en solo
 * lectura (la pantalla no escribe) y sin el botón «Explicar con IA». Un fallo de la base se muestra como en las otras pantallas; otro error se propaga.
 */
export default async function PaginaOperar(props?: { readonly searchParams?: Promise<ConsultaOperar> }) {
  const consulta = (await props?.searchParams) ?? {};
  let vista: VistaOperar;
  let soloLectura: boolean;
  let explicarIa: boolean;
  let hoja: EstadoHoja | undefined;
  try {
    const usuario = await exigirSesion();
    soloLectura = esSoloLectura(usuario);
    const ahora = new Date();
    const hoy = fechaEnBogota(ahora);
    // El tablero se separa de la vista (no es serializable): va a la hoja, que no lo lee de nuevo.
    const { tablero, ...laVista } = await datosDeOperar(db, hoy, { conYahoo: !soloLectura });
    vista = laVista;
    explicarIa = await explicarOfrecido(soloLectura);
    // La hoja de vida de la acción: SOLO el dueño (la familia no la carga ni la ve, aunque traiga `?especie=`). La validación del valor es de `datosDeHoja`.
    hoja = soloLectura ? undefined : await cargarHoja(db, { usuarioId: usuario.id, especie: consulta["especie"], hoy, ahora, ...(tablero === undefined ? {} : { tablero }) });
  } catch (error) {
    if (!esErrorDeBase(error)) throw error;
    registrarFalloDeBase("operar", error);
    return <SinBase />;
  }
  const elegida = typeof consulta["especie"] === "string" ? consulta["especie"] : undefined;
  // `?simular=` abre el simulador con esa acción, solo si es una de la lista.
  const pedida = consulta["simular"];
  const simular = typeof pedida === "string" && vista.especies?.some((e) => e.id === pedida) ? pedida : undefined;
  return <Operar vista={vista} soloLectura={soloLectura} explicarIa={explicarIa} reintento={leerReintento(consulta["reintento"])} {...(hoja === undefined ? {} : { hoja })} {...(elegida === undefined ? {} : { elegida })} {...(simular === undefined ? {} : { simular })} />;
}
