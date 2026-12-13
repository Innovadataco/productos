// E3' T5a · ayuda de las pruebas de la fila v6 (no es una prueba): una fila v6 válida armada de la v5, con su `umbrales` y huella recalculada. Datos inventados.
import { huellaSimulacion } from "@/operar/guardadas/huella";
import { copiaJson, filaConSenales } from "./fila-v5.ficticio";

/** La versión de las señales que lleva la fila v6 (literal: la prueba no depende de la constante que se cambia). */
export const SENALES_DE_LA_V6 = "senales-v2";
export const UMBRALES_FICTICIOS = { id: "umbrales-ficticio-1", version: 3 } as const;

const U = (valor: string, unidad: "dias" | "%") => ({ valor, unidad }) as const;

/** Las seis de la v6 tal como se guardan: dividendo y puntas con AVISO, comisión SIN_AVISO (con su `cantidadDesde`), las otras tres como en la v5. */
export const LISTA_V6_FICTICIA = [
  {
    clave: "dividendo",
    estado: "AVISO",
    valor: { fechaEx: "2027-06-17", dias: 5, fechaPago: "2027-06-24", valorPorAccion: "50", total: "500", acciones: "10", antesDeLaEx: "LO_RECIBE_SI_COMPRA_ANTES", moneda: "COP", cobra: "POR_VERIFICAR" },
    umbral: U("7", "dias"),
    motivoSinDato: null,
  },
  { clave: "comision", estado: "SIN_AVISO", valor: { total: "330.0000", pct: "0.3000", cantidadDesde: { tipo: "DESDE", cantidad: "1200" } }, umbral: U("1", "%"), motivoSinDato: null },
  { clave: "no-perder", estado: "INFORMATIVA", valor: { precio: "2207", distanciaPct: "0.3000" }, umbral: null, motivoSinDato: null },
  { clave: "ganancia-real", estado: "INFORMATIVA", valor: { aplica: false, nota: "NO_APLICA_EN_COMPRA" }, umbral: null, motivoSinDato: null },
  { clave: "tendencia", estado: "SIN_DATO", valor: null, umbral: null, motivoSinDato: "HISTORIA_INSUFICIENTE" },
  { clave: "puntas", estado: "AVISO", valor: { compra: "2200", venta: "2210", diferencia: "10", medio: "2205", diferenciaPct: "0.4535", hora: "10:15" }, umbral: U("0.5", "%"), motivoSinDato: null },
] as const;

type Cambios = { readonly lista?: readonly unknown[]; readonly umbrales?: unknown; readonly senales?: string; readonly veredicto?: string };

/** La fila v6, con la huella recalculada desde las partes. `cambios` pisa la lista, el `umbrales` de las versiones, su `senales` o su `veredicto`. */
export function filaV6(cambios: Cambios = {}) {
  const f = copiaJson(filaConSenales("veredicto-v6")) as unknown as Record<string, any>;
  f.versiones = { ...f.versiones, veredicto: cambios.veredicto ?? "veredicto-v6", senales: cambios.senales ?? SENALES_DE_LA_V6, umbrales: "umbrales" in cambios ? cambios.umbrales : { ...UMBRALES_FICTICIOS } };
  f.resultado = { ...f.resultado, senales: { version: cambios.senales ?? SENALES_DE_LA_V6, lista: copiaJson(cambios.lista ?? LISTA_V6_FICTICIA), historia: { usados: 3, noVerificados: 1 } } };
  f.huella = huellaSimulacion({ formato: f.formato, entradas: f.entradas, precio: f.precio, versiones: f.versiones });
  return f;
}
