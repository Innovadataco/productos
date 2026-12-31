/**
 * La relectura de cifras de lo propio. Solo agrega filas de cifras de publicaciones ya guardadas: no crea
 * publicaciones ni toca la marca, el cursor o los vencimientos.
 */
import type { ContadorGasto } from "@/x/contador";
import { publicacionesPropias, type PaginaLeida } from "@/x/leer";
import { cifrasPropias } from "./armar-lote";
import { conRenovacion, crearLector, type DepsFuente } from "./leer-fuente";
import { relecturasQueTocan, type SituacionRelectura } from "./relectura";
import { sinFrenar } from "./sin-frenar";
import type { Relectura } from "./tipos";
import { DIA_MS, HORA_MS } from "./ventana";

type Hora = Extract<Relectura, { tipo: "hora" }>;
type Diaria = Extract<Relectura, { tipo: "dia" }>;

interface Leido {
  readonly fin: PaginaLeida["fin"];
  /** La creación más vieja que X entregó. */
  readonly masVieja: Date | null;
}

interface Situacion extends SituacionRelectura {
  readonly horaNoAntesDe: Date | null;
}

async function situacionDe(d: DepsFuente): Promise<Situacion> {
  const a = d.ajustes;
  const ahora = d.ahora();
  const plazo = Math.max(a.relecturaHoraAtrasMaxHoras * HORA_MS, a.relecturaPropiasDias * DIA_MS);
  const estado = await d.almacen.leerRelectura();
  const propias = await d.almacen.propiasDesde(new Date(ahora.getTime() - plazo));
  const { esDuenoDeLaApp } = d.sesion.vigente().cuenta;
  return { ...estado, ahora, esDuenoDeLaApp, propias };
}

const masViejaDe = (antes: Date | null, pagina: PaginaLeida): Date | null =>
  pagina.publicaciones.reduce((v, p) => (v === null || p.creadaEn < v ? p.creadaEn : v), antes);

/**
 * Cada página se guarda antes de pedir la siguiente. Un solo intento, sin reintentos del conector; si X rechaza
 * el token, se renueva y se sigue desde la página que faltaba.
 */
async function leerPaginas(d: DepsFuente, r: Relectura, contador: ContadorGasto): Promise<Leido> {
  let leido: Leido = { fin: "sigue", masVieja: null };
  let cursor: string | undefined;
  let quedan = r.tipo === "hora" ? r.topePaginas : 1;
  await conRenovacion(d.sesion, async () => {
    const { id } = d.sesion.vigente().cuenta;
    const paginas = publicacionesPropias(crearLector(d, contador, { intentos: 1 }), id, {
      desdeFecha: r.desdeFecha,
      ...(r.tipo === "hora" ? { hastaFecha: r.hastaFecha } : {}),
      porPagina: r.porPagina,
      topePaginas: quedan,
      cursor,
      senal: d.x.senal,
    });
    for await (const pagina of paginas) {
      const cifras = cifrasPropias(pagina.publicaciones, id, d.ahora());
      await d.almacen.guardarRelectura(d.turnoId, { cifras });
      leido = { fin: pagina.fin, masVieja: masViejaDe(leido.masVieja, pagina) };
      cursor = pagina.siguiente ?? undefined;
      quedan -= 1;
    }
  });
  return leido;
}

/** Devuelve desde dónde quedó todo leído. */
async function releerDia(d: DepsFuente, s: Situacion, r: Diaria, contador: ContadorGasto): Promise<Date | undefined> {
  // Antes de llamar: falle o muera el proceso, no se vuelve a pedir ese día.
  await d.almacen.guardarRelectura(d.turnoId, { dia: r.dia });
  const { fin, masVieja } = await leerPaginas(d, r, contador);
  if (fin === "x_no_da_mas") return r.desdeFecha;
  if (masVieja === null) return undefined;
  const fuera = s.propias.filter((p) => p.creadaEn >= r.desdeFecha && p.creadaEn < masVieja).length;
  d.registro.error("publicaciones propias fuera de la relectura diaria", { fuera });
  return masVieja;
}

async function releerHora(d: DepsFuente, r: Hora, contador: ContadorGasto): Promise<void> {
  const espera = new Date(d.ahora().getTime() + d.ajustes.relecturaHoraEsperaMin * 60_000);
  // Antes de llamar: si la llamada falla o el proceso muere, la espera ya está puesta.
  await d.almacen.guardarRelectura(d.turnoId, { horaNoAntesDe: espera });
  const { fin } = await leerPaginas(d, r, contador);
  if (fin !== "x_no_da_mas") {
    d.registro.error("la relectura a la hora quedó cortada", { fin });
    return;
  }
  await d.almacen.guardarRelectura(d.turnoId, { horaHasta: r.horaHasta, horaNoAntesDe: null });
}

const horaDe = (s: Situacion, d: DepsFuente): Hora | undefined =>
  relecturasQueTocan(s, d.ajustes).find((r) => r.tipo === "hora");

async function releer(d: DepsFuente, contador: ContadorGasto): Promise<void> {
  const s = await situacionDe(d);
  const diaria = relecturasQueTocan(s, d.ajustes).find((r) => r.tipo === "dia");
  let cubiertasDesde: Date | undefined;
  // La diaria primero, para no pedir a la hora lo que ella cubra. Si falla, la de la hora sigue.
  if (diaria) {
    await sinFrenar(d, "las cifras del día", async () => {
      cubiertasDesde = await releerDia(d, s, diaria, contador);
    });
  }
  const antes = horaDe(s, d);
  const hora = horaDe({ ...s, cubiertasDesde }, d);
  if (antes && !hora) return d.almacen.guardarRelectura(d.turnoId, { horaHasta: antes.horaHasta });
  if (!hora || (s.horaNoAntesDe !== null && s.ahora < s.horaNoAntesDe)) return;
  await releerHora(d, hora, contador);
}

export const leerCifras = (d: DepsFuente, contador: ContadorGasto): Promise<void> =>
  sinFrenar(d, "las cifras", () => releer(d, contador));
