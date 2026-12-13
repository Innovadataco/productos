/**
 * Apoyo de las pruebas de RECOMENDACION (frente R): un paquete `hechos-v3` INVENTADO (especies FICTICIA-*, fechas de 2027)
 * con una compra de la especie ALFA, la caja antes y después, el peso, el plan, el abanico y un derivado. Lo usan las
 * pruebas del contrato (R3) y, después, las del armador, la vista, el validador y la pantalla.
 */
import { entradaDeCatalogo, type ClaveHecho } from "@/ia/catalogo";
import type { EntradaHecho, EntradaPaquete, IdHecho } from "@/ia/contrato";
import { presentar } from "@/ia/presentar";
import { AYER_FICTICIO, ESPECIE_ALFA, FUENTE_FICTICIA, HOY_FICTICIO } from "../apoyo/hechos.ficticio";

type Extra = Partial<Omit<EntradaHecho, "id" | "clave" | "valor" | "presentacion">>;

/** Un hecho de RECOMENDACION con la presentación que da `presentar` para la unidad que el catálogo le pone a la clave. */
export function hechoRecomendacion(id: IdHecho, clave: string, valor: string, extra: Extra = {}): EntradaHecho {
  const entrada = entradaDeCatalogo("RECOMENDACION" as never, clave);
  if (entrada === null) throw new Error(`Clave fuera del catálogo de RECOMENDACION en un apoyo de prueba: ${clave}`);
  return {
    id, clave: clave as ClaveHecho, valor, presentacion: presentar(valor, entrada.unidad), fuente: FUENTE_FICTICIA, fecha: AYER_FICTICIO,
    calidad: "VERIFICADO", direccion: "NO_APLICA", cercania: "NO_APLICA", frescura: "RECIENTE", obligatorio: false, ...extra,
  };
}

/** Una compra ficticia de la especie ALFA: pasa `construirPaquete` con el catálogo de RECOMENDACION. */
export function entradaRecomendacion(): EntradaPaquete {
  const h = hechoRecomendacion;
  return {
    tipo: "RECOMENDACION",
    hoy: HOY_FICTICIO,
    versionesCalculo: { recomendacion: "armador-recomendacion-v1" },
    avisos: [],
    hechos: [
      h("H01", "ESPECIE_NOMBRE", ESPECIE_ALFA),
      h("H02", "FECHA_HOY", HOY_FICTICIO, { fecha: HOY_FICTICIO, frescura: "HOY" }),
      h("H03", "ORDEN_CANTIDAD_COMPRA", "1237", { sujeto: "H01", obligatorio: true }),
      h("H04", "ORDEN_PRECIO_LIMITE", "4613", { sujeto: "H01", obligatorio: true }),
      h("H05", "ORDEN_VALOR", "5706481", { sujeto: "H01", obligatorio: true }),
      h("H06", "CAJA_ANTES", "6200000", { obligatorio: true }),
      h("H07", "CAJA_DESPUES", "493519", { obligatorio: true }),
      h("H08", "PESO_ANTES", "21.4", { sujeto: "H01" }),
      h("H09", "PESO_DESPUES", "37.9", { sujeto: "H01", direccion: "SUBE", obligatorio: true }),
      h("H10", "HHI_ANTES", "0.184"),
      h("H11", "HHI_DESPUES", "0.241", { direccion: "SUBE" }),
      h("H12", "REGLA_DEL_PLAN", "2027-02-03", { sujeto: "H01" }),
      h("H13", "REGLA_NIVEL_SI_BAJA", "4300", { sujeto: "H12" }),
      h("H14", "ABANICO_BAJO_MEDIO", "4120", { sujeto: "H01" }),
      h("H15", "ABANICO_CENTRAL_MEDIO", "4701", { sujeto: "H01" }),
      h("H16", "ABANICO_ALTO_MEDIO", "5230", { sujeto: "H01" }),
      h("H17", "COMPRA_SUPERA_CAJA", "311", { sujeto: "H01", obligatorio: true }),
    ],
  } as unknown as EntradaPaquete;
}

/** Las claves de RECOMENDACION: la unidad y la política de sujeto de cada una (el contrato que usan el armador, el validador y la pantalla). */
export const CLAVES_RECOMENDACION: Readonly<Record<string, readonly [string, string]>> = {
  ESPECIE_NOMBRE: ["NOMBRE", "NINGUNO"], FECHA_HOY: ["FECHA", "NINGUNO"],
  ORDEN_CANTIDAD_COMPRA: ["ACCIONES", "EXIGIDO"], ORDEN_CANTIDAD_VENTA: ["ACCIONES", "EXIGIDO"], ORDEN_PRECIO_LIMITE: ["PESOS", "EXIGIDO"], ORDEN_VALOR: ["PESOS", "EXIGIDO"],
  ORDEN_COMISION: ["PESOS", "NINGUNO"], ORDEN_COMISION_PORCENTAJE: ["PORCENTAJE", "NINGUNO"], ORDEN_COMISION_MINIMA: ["PESOS", "NINGUNO"],
  CAJA_ANTES: ["PESOS", "NINGUNO"], CAJA_DESPUES: ["PESOS", "NINGUNO"],
  PESO_ANTES: ["PORCENTAJE", "EXIGIDO"], PESO_DESPUES: ["PORCENTAJE", "EXIGIDO"], CIERRE_ESPECIE: ["PESOS", "EXIGIDO"], FECHA_CIERRE_ESPECIE: ["FECHA", "EXIGIDO"],
  DIAS_HABILES_CIERRE: ["DIAS", "EXIGIDO"], COSTO_PROMEDIO: ["PESOS", "EXIGIDO"], GANANCIA_PERDIDA_PORCENTAJE: ["PORCENTAJE", "EXIGIDO"],
  HHI_ANTES: ["PUNTOS", "NINGUNO"], HHI_DESPUES: ["PUNTOS", "NINGUNO"], NUMERO_ESPECIES: ["ESPECIES", "NINGUNO"],
  REGLA_DEL_PLAN: ["FECHA", "OPCIONAL"], REGLA_NIVEL_SI_SUPERA: ["PESOS", "EXIGIDO"], REGLA_NIVEL_SI_BAJA: ["PESOS", "EXIGIDO"],
  REGLA_ACCION_COMPRA: ["ACCIONES", "EXIGIDO"], REGLA_ACCION_VENTA: ["ACCIONES", "EXIGIDO"], REGLA_PLAZO: ["FECHA", "OPCIONAL"], REGLA_DISTANCIA: ["PORCENTAJE", "EXIGIDO"],
  HISTORIA_VARIACION_CORTO: ["PORCENTAJE", "EXIGIDO"], HISTORIA_VARIACION_MEDIO: ["PORCENTAJE", "EXIGIDO"], HISTORIA_VARIACION_LARGO: ["PORCENTAJE", "EXIGIDO"],
  HISTORIA_RANGO_MINIMO: ["PESOS", "EXIGIDO"], HISTORIA_RANGO_MAXIMO: ["PESOS", "EXIGIDO"], HISTORIA_VOLATILIDAD: ["PORCENTAJE", "EXIGIDO"],
  ABANICO_BAJO_MEDIO: ["PESOS", "EXIGIDO"], ABANICO_CENTRAL_MEDIO: ["PESOS", "EXIGIDO"], ABANICO_ALTO_MEDIO: ["PESOS", "EXIGIDO"],
  ABANICO_BAJO_LARGO: ["PESOS", "EXIGIDO"], ABANICO_CENTRAL_LARGO: ["PESOS", "EXIGIDO"], ABANICO_ALTO_LARGO: ["PESOS", "EXIGIDO"],
  PROXIMO_EX_DIVIDENDO: ["FECHA", "EXIGIDO"], DIAS_A_EX_DIVIDENDO: ["DIAS", "EXIGIDO"], DIVIDENDO_POR_ACCION: ["PESOS", "EXIGIDO"],
  DIVIDENDO_FECHA_PAGO: ["FECHA", "EXIGIDO"], DIVIDENDO_BRUTO_ESTIMADO: ["PESOS", "EXIGIDO"],
  COMPRA_SUPERA_CAJA: ["PESOS", "EXIGIDO"], VENTA_SUPERA_TENENCIA: ["ACCIONES", "EXIGIDO"], BAJO_MINIMO: ["PESOS", "EXIGIDO"], REGLA_CONTRARIA: ["PORCENTAJE", "EXIGIDO"],
  CERCA_FECHA_EX: ["DIAS", "EXIGIDO"], CONCENTRACION_SOBRE_UMBRAL: ["PORCENTAJE", "NINGUNO"], DATO_ATRASADO: ["DIAS", "EXIGIDO"], HISTORIA_INSUFICIENTE: ["MESES", "EXIGIDO"],
  OPCION_CANTIDAD_CUBRE_CAJA: ["ACCIONES", "EXIGIDO"], OPCION_CANTIDAD_SOBRE_MINIMO: ["ACCIONES", "EXIGIDO"], OPCION_DIA_DESPUES_FECHA_EX: ["FECHA", "EXIGIDO"],
};
