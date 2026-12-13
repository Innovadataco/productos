/** Apoyo de las pruebas del paquete de RECOMENDACION (R-IA1): datos INVENTADOS `.ficticio.` (FICTICIA-A, FICTICIA-B, FICTICIA-C; fechas de 2027). */
import { crearDato, ENTRADAS, IDS, entradaDeId, type Dato } from "@/ia/recomendacion/ids";
import { VERSION_PAQUETE_RECO, type PaqueteReco } from "@/ia/recomendacion/paquete";

type Valores = Readonly<Record<string, string | number>>;
const SECCIONES_FICTICIAS: Readonly<Record<string, Valores>> = {
  A: { OP_LADO: "COMPRAR", OP_ESPECIE: "FICTICIA-A", OP_CANTIDAD: 2000, OP_PRECIO_TRII: 2775, OP_VALOR: 5550000, OP_FECHA: "2027-03-16" },
  B: { CALIDAD_B: "OK", COSTO_COMISION_COMPRA: 33300, COSTO_COMISION_VENTA: 33300, COSTO_EQUILIBRIO: 3015, COSTO_EQUILIBRIO_CON_DIVIDENDO: 2940, VENTA_REALIZADA: 5400000, VENTA_RECOMPRA: 5550000, COSTO_SPREAD: 150000, COSTO_SALIDA_INMEDIATA: 216600 },
  C: { CALIDAD_C: "OK", POS_CANTIDAD: 3000, POS_COSTO_PROMEDIO: 2710, POS_VALOR: 8325000, POS_GP: 195000, POS_GP_PCT: 2.4, POS_PESO: 18.5, LOTE_1_CANTIDAD: 1000, LOTE_1_PRECIO: 2650, LOTE_1_FECHA: "2027-01-12", LOTE_1_DIAS: 63, LOTE_2_CANTIDAD: 2000, LOTE_2_PRECIO: 2740, LOTE_2_FECHA: "2027-02-02", LOTE_2_DIAS: 42 },
  D: { CALIDAD_D: "OK", DIV_PROX_FECHA: "2027-04-08", DIV_PROX_MONTO: 75, DIV_PROX_TOTAL: 150000, DIV_PROX_DIAS: 23, DIV_HIST_1_FECHA: "2026-10-09", DIV_HIST_1_MONTO: 70 },
  E: { CALIDAD_E: "OK", HIST_ULTIMO_CIERRE: 2775, HIST_VAR_1M: 3.2, HIST_VAR_3M: -1.5, HIST_VAR_12M: 14.8, HIST_VOLATILIDAD: 21.3, HIST_CAIDA_MAX: -17.6 },
  N: { CALIDAD_N: "OK", N_VAR: 0.4, N_RANGO_MIN: 2740, N_RANGO_MAX: 2790, N_POSICION_RANGO: 70, N_TENDENCIA_1H: "SUBE", N_HORA_ULTIMO: 905, N_RETRASO_MIN: 0, N_ESTADO: "EN_RUEDA_CON_RETRASO", N_DIF_TRII: 0 },
  F: { CALIDAD_F: "OK", PROB_1M_SUPERA: 31, PROB_1M_P5: 2610, PROB_1M_P95: 2950, PROB_1M_GANANCIA: -68000, PROB_1M_PERDIDA_P5: 380000, PROB_3M_SUPERA: 45, PROB_3M_P5: 2480, PROB_3M_P95: 3200, PROB_3M_GANANCIA: 12000, PROB_3M_PERDIDA_P5: 610000 },
  G: { CALIDAD_G: "OK", PORT_CAJA_ANTES: 6200000, PORT_CAJA_DESPUES: 650000, PORT_HHI_ANTES: 0.214, PORT_HHI_DESPUES: 0.268, ESP_1_NOMBRE: "FICTICIA-A", ESP_1_PESO_ANTES: 18.5, ESP_1_PESO_DESPUES: 31.2, ESP_2_NOMBRE: "FICTICIA-B", ESP_2_PESO_ANTES: 40.1, ESP_2_PESO_DESPUES: 33.7 },
  H: { CALIDAD_H: "OK", PLAN_MINIMO_ORDEN: 500000, PLAN_NIVEL: 2950, PLAN_PLAZO: 12, PLAN_ESTADO: "EN_REGLA" },
  R: { MEM_1_RECOMENDACION: "NO", MEM_1_FECHA: "2027-02-10", MEM_1_RESULTADO_1M: 1.8 },
  V: { CALIDAD_V: "OK", VERED_DECISION: "ESPERAR", VERED_HASTA: "2027-04-08", VERED_PLAZO_MINIMO: "2027-06-15", VERED_MOTIVO_1: "DIVIDENDO_PENDIENTE", VERED_MOTIVO_2: "PROBABILIDAD_BAJA" },
  T: { T_IMPUESTOS: "POR_CONFIRMAR" },
};

function seccion(valores: Valores): Record<string, Dato> {
  return Object.fromEntries(Object.entries(valores).map(([id, v]) => [id, crearDato(id, v)]));
}

/** La compra ficticia de ejemplo: 2.000 acciones de FICTICIA-A a $ 2.775, equilibrio $ 3.015. */
export function paqueteFicticio(): PaqueteReco {
  return { tipo: "RECOMENDACION", version: VERSION_PAQUETE_RECO, hoy: "2027-03-16", secciones: Object.fromEntries(Object.entries(SECCIONES_FICTICIAS).map(([s, v]) => [s, seccion(v)])) } as PaqueteReco;
}

/** Valor de PEOR CASO (el más largo) para una plantilla. */
function valorMaximo(id: string): string | number {
  const e = entradaDeId(id)!;
  if (e.tipo === "FECHA") return "2027-12-31";
  if (e.tipo === "NOMBRE") return "FICTICIA-" + "X".repeat(39);
  if (e.tipo === "ENUM" || e.tipo === "FECHA_O_ENUM") return Object.entries(e.etiquetas!).sort((a, b) => b[1].length - a[1].length)[0]![0];
  if (e.tipo === "HORA") return 1439;
  if (e.tipo === "MINUTOS") return 999;
  if (e.tipo === "PUNTOS") return 0.999;
  if (e.tipo === "PORCENTAJE") return -99.9;
  if (e.tipo === "PESOS") return -9999999999;
  return 99999;
}

/** El paquete de MAYOR tamaño: todos los ids del catálogo (todos los topes llenos) con valores de peor caso. */
export function paqueteMaximo(): PaqueteReco {
  const porSeccion: Record<string, Record<string, Dato>> = {};
  for (const id of IDS) {
    const e = entradaDeId(id)!;
    const s = (porSeccion[e.seccion] ??= {});
    s[id] = crearDato(id, id.startsWith("CALIDAD_") ? "OK" : valorMaximo(id));
  }
  return { tipo: "RECOMENDACION", version: VERSION_PAQUETE_RECO, hoy: "2027-12-31", secciones: porSeccion } as PaqueteReco;
}
export const PLANTILLAS = ENTRADAS.map((e) => e.plantilla);
