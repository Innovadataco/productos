/**
 * La relectura de cifras de lo propio. Solo agrega una fila de cifras por publicación ya guardada: no crea
 * publicaciones ni toca la marca, el cursor o los vencimientos.
 */
import type { ContadorGasto } from "@/x/contador";
import {
  ErrorXNoDisponible,
  ErrorXPaginacionRepetida,
  ErrorXPeticionRechazada,
  ErrorXRespuestaInvalida,
} from "@/x/errores";
import { publicacionesPropias } from "@/x/leer";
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
  const propias = await d.almacen.propiasDesde(new Date(ahora.getTime() - plazo));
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

/** Cada página se guarda antes de pedir la siguiente. */
async function guardarCifras(d: DepsFuente, r: Relectura, contador: ContadorGasto): Promise<void> {
  const cuentaId = d.sesion.vigente().cuenta.id;
  for await (const pagina of pedir(d, r, contador)) {
    const cifras = cifrasPropias(pagina.publicaciones, cuentaId, d.ahora());
    await d.almacen.guardarRelectura(d.turnoId, { cifras });
  }
}

/**
 * Fallas de la lectura misma. Las de la hora no suben: se perdió esa hora y la pausa frenaría las menciones.
 * Lo demás (límite, permiso, saldo, la base) sí sube, porque cambia lo que el ciclo debe hacer.
 */
const PERDIBLES = [ErrorXNoDisponible, ErrorXRespuestaInvalida, ErrorXPeticionRechazada, ErrorXPaginacionRepetida];

async function releer(d: DepsFuente, r: Relectura, contador: ContadorGasto): Promise<void> {
  // Antes de llamar: falle o muera el proceso, no se vuelve a pedir lo mismo.
  const intento = r.tipo === "dia" ? { dia: r.dia } : { horaHasta: r.horaHasta };
  await d.almacen.guardarRelectura(d.turnoId, intento);
  try {
    await conRenovacion(d.sesion, () => guardarCifras(d, r, contador));
  } catch (error) {
    const perdible = PERDIBLES.find((clase) => error instanceof clase);
    if (r.tipo !== "hora" || !perdible) throw error;
    d.registro.error("se perdió una relectura de cifras a la hora", { error: perdible.name });
  }
}

export async function leerCifras(d: DepsFuente, contador: ContadorGasto): Promise<void> {
  const tocan = await queToca(d);
  // La diaria primero: se intenta una vez, así que si falla la de la hora no la deja sin turno.
  for (const tipo of ["dia", "hora"] as const) {
    const relectura = tocan.find((r) => r.tipo === tipo);
    if (relectura) await releer(d, relectura, contador);
  }
}
