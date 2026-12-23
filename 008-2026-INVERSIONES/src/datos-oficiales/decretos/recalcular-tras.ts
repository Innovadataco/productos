/**
 * INV-SPEC-18 · F3b · El recálculo de los esperados que corre tras guardar un decreto, para quien YA tiene el módulo cargado (la ruta /api/decretos,
 * por registrar.ts, con import estático: así el candado de escrituras ve ruta → registrar → recalcular). Lo recibe `guardarDecretos` por inyección
 * (`EntradaGuardar.recalcular`); este archivo no lo llama nadie más. Origen «decreto», aplicando, y la huella de éxito en el log (solo conteos y
 * código: nunca nemotécnicos, ids ni valores). Si falla, sube: `guardarDecretos` lo atrapa y registra la huella del fallo; el decreto ya está guardado.
 */
import { recalcularEsperados } from "../../esperados/recalcular";
import type { RecalcularTrasGuardar } from "./guardar";

export const recalcularTrasDecreto: RecalcularTrasGuardar = async (db, instrumentoIds) => {
  const r = await recalcularEsperados(db, { origen: "decreto", aplicar: true, instrumentoIds });
  console.log(r.huella);
};
