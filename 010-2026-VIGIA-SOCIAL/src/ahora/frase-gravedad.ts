/** La frase de gravedad alta: las de hoy, con su hora, aunque ya no sean de la ventana. */
import { GRAVES_RECIENTES, type GravedadAlta, type Resumen } from "./resumen";
import { conMayuscula, enLaVentana, enPalabras, llegaron, menciones, porTema } from "./textos";
import { conArticulo, diasDesde, horaDeReloj, relojDe } from "./tiempo";

/** Las de hoy comparten un «a las», salvo que alguna sea «a la 1:05»; las de ayer van como «ayer, 23:50». */
function horas(fechas: readonly Date[], r: Resumen): string {
  const trozos = fechas.map((en) => {
    const hhmm = horaDeReloj(relojDe(en, r.zona));
    return diasDesde(en, r.ahora, r.zona) === 0 ? { hhmm, texto: hhmm } : { hhmm: null, texto: `ayer, ${hhmm}` };
  });
  const articulos = new Set(trozos.flatMap((t) => (t.hhmm ? [conArticulo(t.hhmm).split(" ")[0]] : [])));
  const primeraDeHoy = trozos.findIndex((t) => t.hhmm !== null);
  const textos = trozos.map((t, i) => (t.hhmm && (articulos.size > 1 || i === primeraDeHoy) ? `a ${conArticulo(t.texto)}` : t.texto));
  return textos.length === 1 ? textos[0]! : `${textos.slice(0, -1).join(", ")} y ${textos.at(-1)}`;
}

function cuando({ total, deAyer }: GravedadAlta, ventanaMin: number): string {
  if (deAyer === 0) return "Hoy";
  if (deAyer < total) return "Entre ayer y hoy";
  return conMayuscula(enLaVentana(ventanaMin));
}

/** Si alguna de las más nuevas perdió su hora, no se sabe cuál fue la última. */
function cuales({ gravedadAlta: { total }, hoy }: Resumen, conHora: number): string {
  if (conHora < Math.min(total, GRAVES_RECIENTES)) return `${enPalabras(conHora).toLowerCase()} de ellas`;
  return hoy.completo ? "las últimas" : "las últimas que me constan";
}

export function fraseDeGravedad(r: Resumen): string | null {
  const g = r.gravedadAlta;
  if (g.total === 0) return null;
  const inicio = `${cuando(g, r.ventanaMin)} ${llegaron(g.total)} ${menciones(g.total)} de gravedad alta`;
  const fechas = g.recientes.map((m) => m.en).toSorted((a, b) => a.getTime() - b.getTime());
  // Sin su publicación, la hora no es de fiar (se le quitan los minutos): se cuentan y no se les da una.
  if (fechas.length === 0) return `${inicio}.`;
  if (g.total > 1) return `${inicio}; ${cuales(r, fechas.length)}, ${horas(fechas, r)}.`;
  const tema = g.recientes[0]?.tema;
  return `${inicio}, ${horas(fechas, r)}${tema ? `, ${porTema(tema)}` : ""}.`;
}
