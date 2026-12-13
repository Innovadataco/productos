/**
 * El costo promedio por acción con sus DOS cifras en una sola línea: «$ X sin comisiones · $ Y con comisiones» (decisión de Fábrica y el Líder).
 * Solo presentación: las dos salen de src/lotes/costo.ts (sin comisión: `costoSinComisionDelLote`; con comisión: `costoDelLote` o el costo abierto
 * con comisión) y llegan ya formateadas. Cada cifra va con su rótulo en el mismo texto, así el lector de pantalla las lee con él y no como dos
 * números sueltos. Cada una es un bloque que no se parte (nowrap); si la línea no cabe, corta en el «·» (que se queda al final de la primera).
 */
import "./costo-dos-cifras.css";
import { CON_COMISIONES, SIN_CIFRA, SIN_COMISIONES } from "./costo-dos-cifras-textos";

/** `con` null (no se pudo calcular el costo con comisión): se muestra «—» con su rótulo, nunca la cifra de sin comisiones. */
export function CostoDosCifras({ sin, con }: { readonly sin: string; readonly con: string | null }) {
  return (
    <>
      <span className="costo-dos-parte" data-costo="sin">{`${sin} ${SIN_COMISIONES} ·`}</span>{" "}
      <span className="costo-dos-parte" data-costo="con">{`${con ?? SIN_CIFRA} ${CON_COMISIONES}`}</span>
    </>
  );
}
