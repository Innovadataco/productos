import { esSoloLectura } from "@/auth/roles";
import { exigirSesion } from "@/auth/sesion";
import { frescuraDelCorte, ultimaConciliacion, type CorteDisponible, type Frescura } from "@/conciliacion/leer";
import type { CalendarioBvc } from "@/precios/negociacion";
import { db } from "@/lib/db";
import { fechaEnBogota } from "@/precios/horario";
import type { PrismaClient } from "@prisma/client";
import { obtenerResumen, type Resumen } from "@/tablero/datos";
import { obtenerEvolucion } from "@/tablero/datos-evolucion";
import { calendarioConRespaldo } from "./_comun/calendario-con-respaldo";
import { resumenDelDia } from "./_comun/resumen-ia/leer";
import type { VistaResumenIa } from "./_comun/resumen-ia/tipos";
import { SinBase, esErrorDeBase, registrarFalloDeBase } from "./_comun/sin-base";
import { aLineaDelTablero } from "./tablero/linea-conciliacion";
import { datosDeRiesgo } from "./tablero/riesgo/datos";
import type { VistaRiesgo } from "./tablero/riesgo/vista";
import { aEvolucionVista, aVista, type ContextoAtraso } from "./tablero/serializar";
import { Tablero } from "./tablero/Tablero";
import type { EvolucionVista, LineaConciliacionVista } from "./tablero/tipos";

// Lee la base en cada visita: los datos son locales y cambian con cada carga.
export const dynamic = "force-dynamic";

/**
 * La evolución es secundaria: si su cálculo falla (un dato que no cuadra, no la base), el tablero se pinta igual con
 * un aviso y se registra solo el nombre del error (el mensaje podría traer cifras). Si lo que falla es la base (`esErrorDeBase`), se propaga
 * y la página dice «No se pudo leer la base».
 */
async function leerEvolucion(base: PrismaClient, resumen: Resumen): Promise<EvolucionVista | null> {
  try {
    return aEvolucionVista(await obtenerEvolucion(base, resumen));
  } catch (error) {
    if (esErrorDeBase(error)) throw error;
    console.error(`[tablero] no se pudo calcular la evolución (${error instanceof Error ? error.name : "desconocido"})`);
    return null;
  }
}

/**
 * El riesgo y los puntos para revisar son secundarios (BORRADO de /analisis): si su cálculo falla (un dato que no cuadra, no la
 * base), el tablero se pinta igual con un aviso y se registra solo el nombre del error. Si el fallo es de la base al leer el plan
 * vigente, se propaga y la página dice «No se pudo leer la base»; el del propio análisis (la historia, el diario) lo atrapa
 * `leerPortafolioDelTablero` (lo registra como «tablero-riesgo») y el riesgo sale como «no se pudo calcular».
 */
async function leerRiesgo(base: PrismaClient, resumen: Resumen, atraso: ContextoAtraso): Promise<VistaRiesgo | null> {
  try {
    return await datosDeRiesgo(base, resumen.tablero, fechaEnBogota(atraso.ahora), atraso);
  } catch (error) {
    if (esErrorDeBase(error)) throw error;
    console.error(`[tablero] no se pudo calcular el riesgo (${error instanceof Error ? error.name : "desconocido"})`);
    return null;
  }
}

/**
 * La línea de la conciliación: lo guardado de la última y, si está conciliada, si sigue al día (BORRADO de /conciliacion: el estado que
 * más importa conservar; el detalle está en /datos-oficiales). Sin conciliar no hay estado que decir. Dos lecturas encadenadas entre sí
 * (la frescura necesita el corte), pero sin relación con las demás del tablero.
 */
async function leerConciliacionDelTablero(base: PrismaClient): Promise<LineaConciliacionVista> {
  const ultima: CorteDisponible | null = await ultimaConciliacion(base);
  const frescura: Frescura | null = ultima === null || ultima.resultado === null ? null : await frescuraDelCorte(base, ultima.fechaCorte);
  return aLineaDelTablero(ultima, frescura);
}

export default async function Inicio() {
  let resumen: Resumen;
  let conciliacion: LineaConciliacionVista;
  let evolucion: EvolucionVista | null;
  let riesgo: VistaRiesgo | null;
  let soloLectura: boolean;
  let resumenIa: VistaResumenIa;
  let calendario: CalendarioBvc;
  // El instante de esta carga: con él se sacan el día de Colombia del riesgo y los días hábiles de atraso de los cierres (el mismo para los dos).
  const ahora = new Date();
  try {
    // Revalida la sesión contra la base (D-014). Sin sesión, `redirect` lanza y el catch la deja pasar. El familiar,
    // en solo lectura (frente familia-lectura): ve la marca; lo que escribe lo bloquea el servidor.
    const usuario = await exigirSesion();
    soloLectura = esSoloLectura(usuario);
    // El calendario de la BVC cuenta los días hábiles de atraso de cada cierre (frente fuente-retraso) y no depende de nada: se lee con el resumen.
    [resumen, calendario] = await Promise.all([obtenerResumen(db, { conComision: true }), calendarioConRespaldo(db, "tablero")]);
    // Con el resumen ya leído, lo demás no se espera entre sí: la evolución diaria y la TWR sobre el mismo universo y la misma referencia
    // (frente graficas-tablero), la línea de la conciliación y el riesgo del portafolio (BORRADO de /analisis; con los cierres y su atraso).
    [evolucion, conciliacion, riesgo] = await Promise.all([leerEvolucion(db, resumen), leerConciliacionDelTablero(db), leerRiesgo(db, resumen, { ahora, calendario })]);
    // La tarjeta del resumen DIARIO (E5) va después: su export proyecta bajo el turno y no compite con estas lecturas.
    resumenIa = await resumenDelDia(db, "DIARIO", usuario.id, { dueno: !soloLectura });
  } catch (error) {
    if (!esErrorDeBase(error)) throw error;
    registrarFalloDeBase("tablero", error);
    return <SinBase />;
  }
  return <Tablero vista={aVista(resumen, { ahora, calendario })} conciliacion={conciliacion} evolucion={evolucion} riesgo={riesgo} soloLectura={soloLectura} resumenIa={resumenIa} />;
}
