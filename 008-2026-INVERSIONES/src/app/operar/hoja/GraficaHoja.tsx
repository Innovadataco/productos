"use client";
/**
 * La gráfica de la hoja de vida de la acción (HOJA-G), minimalista: una línea delgada de cierres, el selector
 * 1M · 3M · 6M · 1A · Todo, los hechos pequeños (▲ compra en verde, ▼ venta en rojo, ● dividendo en gris) y las líneas
 * punteadas del costo promedio y de la regla del plan, rotuladas al borde derecho. El detalle de un hecho aparece al tocarlo.
 * Recibe la serie completa UNA vez y recorta el rango en el cliente (src/operar/hoja/serie.ts), sin volver a pedir. Su
 * selector es propio: no mueve el del simulador. Todavía sin cablear en /operar (la pantalla de la hoja la une después).
 * Solo importa módulos puros (sin Prisma): llega al navegador.
 */
import { useMemo, useState } from "react";
import { GraficaTiempo, Selector, type LineaNivel, type LineaVertical, type MarcaEvento } from "@/app/_graficas";
import { cop, copCompacto, etiquetaTick, fecha, numero } from "@/app/tablero/formato";
import { armarSerieHoja, type ClaveRango, type CierresHoja, type EscisionHoja, type FechaExHoja, type HechoHoja, type OrdenHoja } from "@/operar/hoja/serie";
import "./grafica-hoja.css";

const TEXTO_RANGO: Readonly<Record<ClaveRango, string>> = { "1M": "1M", "3M": "3M", "6M": "6M", "1A": "1A", TODO: "Todo" };
const ALTO = 240;
const GUIA = "Toque una marca para ver el detalle";
const TITULO_DATOS = "Datos de la gráfica";
const NOTA_DATOS = "Precio de cierre sin ajustar, comparable con sus órdenes.";
const ETIQUETA_DIVIDENDO = "por acción";
const PALABRA_ESCISION = "escisión";

export interface PropsGraficaHoja {
  readonly nemo: string;
  readonly cierres: CierresHoja;
  readonly ordenes: readonly OrdenHoja[];
  readonly fechasEx: readonly FechaExHoja[];
  /** Las escisiones: no son marca, van como línea vertical gris con su palabra. */
  readonly escisiones?: readonly EscisionHoja[];
  /** null = sin posición: no hay línea de costo. */
  readonly costoPromedio: number | null;
  /** El nivel de la regla vigente y su rótulo ya escrito; null = sin regla. */
  readonly regla: { readonly texto: string; readonly nivel: number } | null;
  /** Opcional: el día de hoy (AAAA-MM-DD); una fecha ex posterior todavía no es un hecho. Sin él, rige el último cierre. */
  readonly hoy?: string;
  /** Las marcas más antiguas que se dejaron fuera por el tope de la vista (`tope.ts`); la gráfica lo dice. Sin el dato o en 0, nada. */
  readonly omitidas?: number;
}

/** Un precio con sus decimales solo si los tiene: $ 1.110 · $ 1.478,11. */
const precio = (v: number): string => (Number.isInteger(v) ? cop(v) : `$ ${numero(v, 2)}`);

function marcaDe(h: HechoHoja): MarcaEvento {
  return {
    id: h.id, tipo: h.tipo, dia: h.fecha,
    ...(h.cantidad === null ? {} : { cantidad: numero(h.cantidad) }),
    precio: precio(h.precio),
    etiquetaPrecio: h.tipo === "dividendo" ? ETIQUETA_DIVIDENDO : "precio",
    ...(h.resultado === null ? {} : { resultado: cop(h.resultado, true) }),
  };
}

function lineasDe(costoPromedio: number | null, regla: PropsGraficaHoja["regla"]): LineaNivel[] {
  return [
    ...(costoPromedio === null ? [] : [{ id: "costo", texto: `Costo promedio (sin comisiones) ${precio(costoPromedio)}`, valor: costoPromedio, tono: "neutro" as const }]),
    ...(regla === null ? [] : [{ id: "regla", texto: regla.texto, valor: regla.nivel, tono: "neutro" as const }]),
  ];
}

/** Las filas que no eran válidas y se dejaron fuera: se dice cuántas (nada si no hubo). */
function Descartadas({ n }: { readonly n: number }) {
  if (n <= 0) return null;
  return <p className="nota g-hoja-descartadas">{n === 1 ? "1 fila descartada" : `${n} filas descartadas`} por datos no válidos.</p>;
}

/** Las marcas que no entraron por el tope: se dice cuántas (nada si no hubo). */
function Omitidas({ n }: { readonly n: number }) {
  if (n <= 0) return null;
  return <p className="nota g-hoja-omitidas">{n === 1 ? "Se omite 1 marca más antigua." : `Se omiten ${numero(n)} marcas más antiguas.`}</p>;
}

const primerYUltimo = (valores: readonly (number | null)[], desde: number, hasta: number): readonly [number, number] | null => {
  const tramo = valores.slice(desde, hasta + 1).filter((v): v is number => v !== null);
  return tramo.length === 0 ? null : [tramo[0]!, tramo[tramo.length - 1]!];
};

export function GraficaHoja(p: PropsGraficaHoja) {
  const [clave, setClave] = useState<ClaveRango>("TODO");
  const [anunciar, setAnunciar] = useState(false);
  const { cierres, ordenes, fechasEx, escisiones, hoy } = p;
  const serie = useMemo(() => armarSerieHoja({ cierres, ordenes, fechasEx, escisiones, hoy }), [cierres, ordenes, fechasEx, escisiones, hoy]);
  const verticales = useMemo<LineaVertical[]>(() => serie.escisiones.map((x) => ({ id: x.id, dia: x.fecha, texto: PALABRA_ESCISION })), [serie]);
  const marcas = useMemo(() => serie.hechos.map(marcaDe), [serie]);
  const { costoPromedio, regla } = p;
  const lineas = useMemo(() => lineasDe(costoPromedio, regla), [costoPromedio, regla]);
  // La misma referencia mientras no cambie la serie: GraficaTiempo memoriza su leyenda y su tabla por ella.
  const series = useMemo(() => [{ id: "cierre", nombre: "Cierre", tono: "neutro" as const, valores: serie.valores }], [serie]);
  // Un rango elegido que la historia de esta acción no cubre (se cambió de acción) no se queda: se vuelve a «Todo».
  const encontrado = serie.rangos.find((r) => r.clave === clave);
  const rango = encontrado?.cubre ? encontrado : serie.rangos[serie.rangos.length - 1];
  const descartadas = <><Descartadas n={serie.descartadas} /><Omitidas n={p.omitidas ?? 0} /></>;
  if (!rango || serie.primerDia === null) return <><p className="nota">Sin cierres todavía para {p.nemo}.</p>{descartadas}</>;

  const [desde, hasta] = [fecha(rango.desde), fecha(serie.dias[serie.ultimo]!)];
  const nota = `La historia empieza el ${fecha(serie.primerDia)}: no alcanza para ese rango.`;
  const opciones = serie.rangos.map((r) => ({ clave: r.clave, texto: TEXTO_RANGO[r.clave], disponible: r.cubre, nota }));
  const extremos = primerYUltimo(serie.valores, rango.inicio, serie.ultimo);
  const resumen = extremos
    ? `${p.nemo}, del ${desde} al ${hasta}: el cierre pasó de ${precio(extremos[0])} a ${precio(extremos[1])}.`
    : `${p.nemo}, del ${desde} al ${hasta}: sin cierres en el rango.`;
  // La guía solo si hay alguna marca a la vista en este rango: sin marcas no hay nada que tocar.
  const hayMarcas = serie.hechos.some((h) => h.indice !== null && h.indice >= rango.inicio);
  const elegir = (k: ClaveRango) => { setClave(k); setAnunciar(true); };
  return (
    <div className="g-fino g-hoja">
      <div className="g-hoja-cabeza">
        <span className="g-hoja-periodo">Del {desde} al {hasta}</span>
        <Selector etiqueta="Rango de fechas" opciones={opciones} valor={rango.clave} alCambiar={elegir} />
      </div>
      {/* El cambio de rango se anuncia; al cargar, calla. */}
      <p className="sr" role="status">{anunciar ? `Mostrando ${TEXTO_RANGO[rango.clave]}: del ${desde} al ${hasta}.` : ""}</p>
      <GraficaTiempo
        titulo={`Cierre de ${p.nemo}`} resumen={resumen} dias={serie.dias} alto={ALTO} ventana={{ desde: rango.inicio, hasta: serie.ultimo }}
        series={series}
        marcas={marcas} lineas={lineas} verticales={verticales}
        guia={hayMarcas ? GUIA : undefined} tituloDatos={TITULO_DATOS} notaDatos={NOTA_DATOS}
        formatoY={precio} formatoEje={copCompacto} formatoDia={fecha} formatoTick={etiquetaTick}
      />
      {descartadas}
    </div>
  );
}
