/**
 * La relectura de cifras de lo propio. Solo agrega una fila de cifras por publicación ya guardada: no crea
 * publicaciones ni toca la marca, el cursor o los vencimientos.
 */
import type { ContadorGasto } from "@/x/contador";
import { ErrorXPaginacionRepetida, ErrorXRespuestaInvalida } from "@/x/errores";
import { publicacionesPropias, type PaginaLeida } from "@/x/leer";
import { cifrasPropias } from "./armar-lote";
import { conRenovacion, crearLector, type DepsFuente } from "./leer-fuente";
import { relecturasQueTocan } from "./relectura";
import type { Relectura } from "./tipos";
import { DIA_MS, HORA_MS } from "./ventana";

async function queToca(d: DepsFuente): Promise<readonly Relectura[]> {
  const a = d.ajustes;
  const ahora = d.ahora();
  const plazo = Math.max(a.relecturaHoraAtrasMaxHoras * HORA_MS, a.relecturaPropiasDias * DIA_MS);
  const { horaHasta, dia } = await d.almacen.leerRelectura();
  const propias = await d.almacen.fechasDePropias(new Date(ahora.getTime() - plazo));
  const { esDuenoDeLaApp } = d.sesion.vigente().cuenta;
  return relecturasQueTocan({ ahora, esDuenoDeLaApp, propias, horaHasta, dia }, a);
}

function pedir(d: DepsFuente, r: Relectura, contador: ContadorGasto) {
  const hora = r.tipo === "hora";
  // La diaria es un solo intento: repetirla es pagar de más.
  const lector = crearLector(d, contador, hora ? {} : { intentos: 1 });
  return publicacionesPropias(lector, d.sesion.vigente().cuenta.id, {
    desdeFecha: r.desdeFecha,
    porPagina: r.porPagina,
    topePaginas: hora ? r.topePaginas : 1,
    senal: d.x.senal,
  });
}

/** Cada página se guarda antes de pedir la siguiente. Devuelve cómo terminó. */
async function guardarCifras(d: DepsFuente, r: Relectura, contador: ContadorGasto): Promise<PaginaLeida["fin"]> {
  const cuentaId = d.sesion.vigente().cuenta.id;
  let fin: PaginaLeida["fin"] = "sigue";
  for await (const pagina of pedir(d, r, contador)) {
    fin = pagina.fin;
    const cifras = cifrasPropias(pagina.publicaciones, cuentaId, d.ahora());
    const terminada = r.tipo === "hora" && fin === "x_no_da_mas";
    await d.almacen.guardarRelectura(d.turnoId, terminada ? { cifras, horaHasta: r.horaHasta } : { cifras });
  }
  return fin;
}

async function releer(d: DepsFuente, r: Relectura, contador: ContadorGasto): Promise<void> {
  // Antes de llamar: falle o muera el proceso, no se vuelve a pedir ese día.
  if (r.tipo === "dia") await d.almacen.guardarRelectura(d.turnoId, { dia: r.dia });
  let fin: PaginaLeida["fin"];
  try {
    fin = await conRenovacion(d.sesion, () => guardarCifras(d, r, contador));
  } catch (error) {
    // Para la pausa es neutro, pero la página se pagó y se repetiría en cada ciclo.
    if (error instanceof ErrorXPaginacionRepetida) throw new ErrorXRespuestaInvalida();
    throw error;
  }
  // La de la hora cortada se vuelve a pedir entera: sin contarlo como falla se pagaría sin llegar a la pausa.
  if (r.tipo === "hora" && fin !== "x_no_da_mas") throw new ErrorXRespuestaInvalida();
}

export async function leerCifras(d: DepsFuente, contador: ContadorGasto): Promise<void> {
  const tocan = await queToca(d);
  // La diaria primero: se intenta una vez, así que si falla la de la hora no la deja sin turno.
  for (const tipo of ["dia", "hora"] as const) {
    const relectura = tocan.find((r) => r.tipo === tipo);
    if (relectura) await releer(d, relectura, contador);
  }
}
