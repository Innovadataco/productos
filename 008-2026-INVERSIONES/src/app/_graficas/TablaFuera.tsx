"use client";
/** La tabla de los hechos que caen fuera de la serie (antes de la primera rueda o después de la última): solo se leen aquí. */
import { nombreMarca } from "./marcas";
import type { MarcaEvento, PropsGraficaTiempo } from "./tipos";

const SIN_DATO = "—";

/** El precio y, si no es un «precio» sino otra cosa (el dividendo, «por acción»), su etiqueta. */
const precioConEtiqueta = (h: MarcaEvento): string => (h.precio === undefined ? SIN_DATO : h.etiquetaPrecio === undefined || h.etiquetaPrecio === "precio" ? h.precio : `${h.precio} ${h.etiquetaPrecio}`);

export function TablaFuera({ p, fuera }: { readonly p: PropsGraficaTiempo; readonly fuera: readonly MarcaEvento[] }) {
  if (fuera.length === 0) return null;
  return (
    <table>
      <caption>Hechos fuera de la serie</caption>
      <thead><tr>
        <th scope="col">Día</th><th scope="col">Hecho</th><th scope="col">Cantidad</th><th scope="col">Precio</th><th scope="col">Resultado</th>
      </tr></thead>
      <tbody>
        {fuera.map((h) => (
          <tr key={h.id}>
            <th scope="row">{p.formatoDia(h.dia)}</th>
            <td>{nombreMarca(h.tipo)}</td><td>{h.cantidad ?? SIN_DATO}</td><td>{precioConEtiqueta(h)}</td><td>{h.resultado ?? SIN_DATO}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
