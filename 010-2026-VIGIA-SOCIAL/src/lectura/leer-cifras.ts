/**
 * La relectura de cifras de lo propio. Solo agrega filas de cifras de publicaciones ya guardadas: no crea
 * publicaciones ni toca la marca, el cursor o los vencimientos.
 */
import type { ContadorGasto } from "@/x/contador";
import { publicacionesPropias, type PaginaLeida } from "@/x/leer";
import type { EstadoRelectura } from "./almacen";
import { cifrasPropias } from "./armar-lote";
import { hayAviso, rachaAlIntentar } from "./estado-extras";
import { conRenovacion, crearLector, type DepsFuente } from "./leer-fuente";
import { relecturasQueTocan, type SituacionRelectura } from "./relectura";
import { sinFrenar } from "./sin-frenar";
import { vigilarVacias } from "./vacia-dudosa";
import type { Relectura } from "./tipos";
import { DIA_MS, diaUtc, HORA_MS } from "./ventana";

type Hora = Extract<Relectura, { tipo: "hora" }>;
type Diaria = Extract<Relectura, { tipo: "dia" }>;

interface Leido {
  readonly fin: PaginaLeida["fin"];
  /** La creación más vieja que X entregó. */
  readonly masVieja: Date | null;
}

type Situacion = SituacionRelectura & EstadoRelectura;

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
  const vacias = vigilarVacias(contador);
  await conRenovacion(d.sesion, async () => {
    const { id } = d.sesion.vigente().cuenta;
    const paginas = publicacionesPropias(crearLector(d, vacias.contador, { intentos: 1 }), id, {
      desdeFecha: r.desdeFecha,
      ...(r.tipo === "hora" ? { hastaFecha: r.hastaFecha } : {}),
      porPagina: r.porPagina,
      topePaginas: quedan,
      cursor,
      senal: d.x.senal,
    });
    for await (const pagina of paginas) {
      vacias.exigirEntendida(pagina);
      const cifras = cifrasPropias(pagina.publicaciones, id, d.ahora());
      await d.almacen.guardarRelectura(d.turnoId, { cifras });
      leido = { fin: pagina.fin, masVieja: masViejaDe(leido.masVieja, pagina) };
      cursor = pagina.siguiente ?? undefined;
      quedan -= 1;
    }
  });
  return leido;
}

/** `true` si algo quedó guardado o X no tiene más que dar. */
async function releerDia(d: DepsFuente, s: Situacion, r: Diaria, contador: ContadorGasto): Promise<boolean> {
  const previo = { intentoDia: s.dia, aciertoEn: s.diaAciertoEn, sinAciertoDesde: s.diaSinAciertoDesde };
  // Antes de llamar: falle o muera el proceso, no se vuelve a pedir ese día.
  const diaSinAciertoDesde = rachaAlIntentar(previo, s.ahora);
  await d.almacen.guardarRelectura(d.turnoId, { dia: r.dia, diaSinAciertoDesde });
  const { fin, masVieja } = await leerPaginas(d, r, contador);
  if (fin === "x_no_da_mas") return true;
  if (masVieja === null) return false;
  const fuera = s.propias.filter((p) => p.creadaEn >= r.desdeFecha && p.creadaEn < masVieja).length;
  d.registro.error("publicaciones propias fuera de la relectura diaria", { fuera });
  return true;
}

/** Lo que se anota al acertar la de la hora: leyéndola ella, o porque la diaria la cubrió. */
const horaAcertada = (d: DepsFuente, horaHasta: Date) => ({
  horaHasta,
  horaAciertoEn: d.ahora(),
  horaSinAciertoDesde: null,
});

/**
 * Con el aviso encendido casi siempre es la escritura la que falla: cada intento se paga y se pierde. Se baja a
 * uno por día UTC y de una sola página.
 */
const enAviso = (s: Situacion): boolean =>
  hayAviso({ intentoDia: s.horaDia, sinAciertoDesde: s.horaSinAciertoDesde }, s.ahora);

async function anotarHora(d: DepsFuente, s: Situacion): Promise<void> {
  const horaNoAntesDe = new Date(d.ahora().getTime() + d.ajustes.relecturaHoraEsperaMin * 60_000);
  const previo = { intentoDia: s.horaDia, aciertoEn: s.horaAciertoEn, sinAciertoDesde: s.horaSinAciertoDesde };
  // Antes de llamar: si la llamada falla o el proceso muere, la espera y la racha ya están puestas.
  const horaSinAciertoDesde = rachaAlIntentar(previo, s.ahora);
  await d.almacen.guardarRelectura(d.turnoId, { horaNoAntesDe, horaDia: diaUtc(s.ahora), horaSinAciertoDesde });
}

async function releerHora(d: DepsFuente, s: Situacion, r: Hora, contador: ContadorGasto): Promise<void> {
  const reducida = enAviso(s);
  if (reducida && s.horaDia === diaUtc(s.ahora)) return;
  await anotarHora(d, s);
  const { fin, masVieja } = await leerPaginas(d, reducida ? { ...r, topePaginas: 1 } : r, contador);
  if (fin === "x_no_da_mas") {
    return d.almacen.guardarRelectura(d.turnoId, { ...horaAcertada(d, r.horaHasta), horaNoAntesDe: null });
  }
  if (!reducida || masVieja === null) {
    d.registro.error("la relectura a la hora quedó cortada", { fin });
    return;
  }
  // La escritura volvió a funcionar, pero falta leer. La espera sigue: así nunca se intenta más que sin aviso.
  await d.almacen.guardarRelectura(d.turnoId, { horaAciertoEn: d.ahora(), horaSinAciertoDesde: null });
}

const horaDe = (s: SituacionRelectura, d: DepsFuente): Hora | undefined =>
  relecturasQueTocan(s, d.ajustes).find((r) => r.tipo === "hora");

/** La diaria, si toca. Si falla, la de la hora sigue, salvo que la falla sea de la cuenta. */
function laDelDia(d: DepsFuente, s: Situacion, r: Diaria, contador: ContadorGasto): Promise<boolean> {
  return sinFrenar(d, "las cifras del día", async () => {
    if (!(await releerDia(d, s, r, contador))) return;
    await d.almacen.guardarRelectura(d.turnoId, { diaAciertoEn: d.ahora(), diaSinAciertoDesde: null });
  });
}

async function releer(d: DepsFuente, contador: ContadorGasto): Promise<void> {
  const previa = await situacionDe(d);
  const diaria = relecturasQueTocan(previa, d.ajustes).find((r) => r.tipo === "dia");
  // Primero la diaria: lo que guarde ya tiene cifra y la de la hora no lo pide, así que se vuelve a mirar.
  if (diaria && !(await laDelDia(d, previa, diaria, contador))) return;
  const s = diaria ? await situacionDe(d) : previa;
  const antes = horaDe(previa, d);
  const hora = horaDe(s, d);
  if (antes && !hora) return d.almacen.guardarRelectura(d.turnoId, horaAcertada(d, antes.horaHasta));
  if (!hora || (s.horaNoAntesDe !== null && s.ahora < s.horaNoAntesDe)) return;
  await releerHora(d, s, hora, contador);
}

export const leerCifras = (d: DepsFuente, contador: ContadorGasto): Promise<boolean> =>
  sinFrenar(d, "las cifras", () => releer(d, contador));
