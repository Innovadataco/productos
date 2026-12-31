/** La frase de gravedad alta: las de hoy, con su hora, aunque ya no sean de la ventana. */
import type { GravedadAlta, Resumen } from "./resumen";
import { enLaVentana, llegaron, menciones, porTema } from "./textos";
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
  const ventana = enLaVentana(ventanaMin);
  return ventana.charAt(0).toUpperCase() + ventana.slice(1);
}

export function fraseDeGravedad(r: Resumen): string | null {
  const g = r.gravedadAlta;
  if (g.total === 0) return null;
  const inicio = `${cuando(g, r.ventanaMin)} ${llegaron(g.total)} ${menciones(g.total)} de gravedad alta`;
  const fechas = g.recientes.map((m) => m.en).toSorted((a, b) => a.getTime() - b.getTime());
  if (g.total > 1) return `${inicio}; las últimas, ${horas(fechas, r)}.`;
  const tema = g.recientes[0]?.tema;
  return `${inicio}, ${horas(fechas, r)}${tema ? `, ${porTema(tema)}` : ""}.`;
}
