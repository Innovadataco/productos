// Entradas INVENTADAS de `aVistaPractica` (FICTICIA-*, fechas de 2027): un caso completo y variantes por cambio. No es una prueba.
import { Prisma } from "@prisma/client";
import type { EntradaVistaPractica } from "@/app/operar/practico/vista";
import { CLAVES_PUNTO, type PuntoCambio } from "@/analisis/puntos/tipos";
import { TRAMOS, importanciaDe } from "@/analisis/puntos/rangos";
import { datosEspecie } from "@/operar/practico/especie";
import { sensibilidadDePrecio } from "@/operar/practico/sensibilidad";
import { simularOperacion } from "@/operar/simulador/simular";
import { analizar } from "@/analisis/analizar";
import { A, CONTEXTO, D, ESTADO, exito, idDe, operacion, regla } from "../../simulador/apoyo/estado.ficticio";
import { tarifaSimple } from "../../tarifa/apoyo/tarifa.ficticio";
import { diasHabiles, portafolio, retornosRepetidos, serieDeRetornos } from "../../../analisis/fixtures/portafolio.ficticio";

export const AHORA = new Date("2027-03-26T22:30:00.000Z"); // 17:30 en Colombia
export const dia = (iso: string): Date => new Date(`${iso}T00:00:00.000Z`);

export function cambioFicticio(clave: (typeof CLAVES_PUNTO)[number], cambio: PuntoCambio["cambio"], a = 0, d = 1, importancia: PuntoCambio["importancia"] = "MEDIA"): PuntoCambio {
  const t = TRAMOS[clave];
  const l = (i: number) => ({ rango: t[Math.min(i, t.length - 1)]!.rango, importancia: importanciaDe(clave, t[Math.min(i, t.length - 1)]!.rango), medido: t[Math.min(i, t.length - 1)]!.limite });
  const sujeto = clave.startsWith("REGLA_") ? ({ tipo: "ORDEN", reglaId: "regla-interna", instrumentoId: idDe(A) } as const) : clave === "PUNTO_CONCENTRACION" || clave === "PROBABILIDAD_BAJO_APORTADO" ? ({ tipo: "PORTAFOLIO" } as const) : ({ tipo: "ESPECIE", instrumentoId: idDe(A) } as const);
  return { clave, sujeto, cambio, antes: cambio === "APARECE" ? null : l(a), despues: cambio === "DESAPARECE" ? null : l(d), importancia, pesoEspecie: 0.3 };
}

const DIAS = diasHabiles("2019-01-02", 300);
/** La especie FICTICIA-A en el motor de análisis, con 300 días de cierres (historia suficiente). */
export function especieConHistoria(cantidad = 37, limite = "1300", referencia = limite) {
  const cierres = serieDeRetornos(DIAS, 1237.4, retornosRepetidos(DIAS.length - 1));
  const e = portafolio([{ id: "FICTICIA-A", cantidad, cierres }]);
  const analisis = analizar(e);
  return datosEspecie({
    analisis: analisis.especies[0], cierres, avisos: analisis.avisos, escisiones: e.historia.escisiones, instrumentoId: "FICTICIA-A",
    limite: D(limite), precioReferencia: D(referencia), costoConComision: D("46000"), cantidad: BigInt(cantidad),
  });
}

/** Una venta de 100 FICTICIA-A a $ 4.613,27 con tarifa de Trii (versión 3) y todo lo demás presente. */
export function entradaCompleta(cambios: Partial<EntradaVistaPractica> = {}): EntradaVistaPractica {
  const op = operacion(A, "VENDER", 100n, "4613.27");
  const contexto = { ...CONTEXTO, tarifas: { VENTA: tarifaSimple("VENTA", { version: 3, porcentaje: D("0.05") }) } };
  const resultado = simularOperacion({ ...ESTADO, reglas: [regla({ id: "m", condicion: "MONTO_ORDEN_BAJO", nivel: D("500000"), accion: "NO_ACTUAR" })] }, op, contexto);
  return {
    ahora: AHORA,
    operacion: op,
    simulacion: exito(resultado),
    nombre: "FICTICIA-A",
    caja: { fuente: "AV", fechaCorte: dia("2027-03-12") },
    cierre: { precio: D("4560.5"), fecha: dia("2027-03-25"), fuente: "yahoo", traidoEn: new Date("2027-03-25T22:05:00.000Z") },
    atrasoHabil: 1,
    // Por omisión hoy NO es día hábil de rueda (así «hace 1 día hábil» no depende de la hora); los casos del rótulo lo cambian.
    hoyHabil: false,
    precioEscrito: null,
    costoVivoConComision: D("5100000"),
    planDesde: dia("2027-01-02"),
    sensibilidad: sensibilidadDePrecio(ESTADO, op, contexto),
    especie: especieConHistoria(),
    proyeccion: {
      estado: "OK", referencia: 4560.5,
      puntos: [{ mes: 3, p5: 3800.4, p50: 4650.2, p95: 5600.9 }, { mes: 12, p5: 3100.1, p50: 4900.7, p95: 7200.3 }],
    },
    analisis: {
      cambios: [cambioFicticio("PESO_ESPECIE", "BAJA", 1, 0, "ALTA"), cambioFicticio("PROBABILIDAD_BAJO_APORTADO", "SUBE", 0, 1)],
      nombres: new Map([[idDe(A), "FICTICIA-A"]]),
      volatilidad: { antes: 0.184, despues: 0.179 },
    },
    ...cambios,
  };
}
void Prisma;
