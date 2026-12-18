/**
 * E2' · D-039 fase 2 · los textos de las señales del dueño (D1 de E2-GATE1.md, con las decisiones de Fábrica del 10:41 y 10:50) y el texto de la ayuda del «?».
 * Dicen lo que se calculó con sus datos: no aconsejan ni juzgan (candado: tests/unit/operar/decision/lenguaje-senales.candado.test.ts). Las plantillas reciben cifras ya
 * escritas. Sin imports: lo usa el componente de cliente; los mínimos de cierres de la 5 y de la 6 los pasa quien llama (vienen de minimo-cierres.ts).
 */
/** «historia insuficiente (410 de 500 cierres)»: una sola plantilla para el plazo de la línea del detalle y para la fila de la sección «Probabilidad». */
const S_INSUFICIENTE = (cierres: string, minimo: string): string => `historia insuficiente (${cierres} de ${minimo} cierres)`;

export const TEXTOS_SENALES = {
  /** Las señales sin umbral (3, 4 y 6) llevan esta palabra; las 1, 2 y 7 no (spec §1b). */
  INFORMATIVA: "Informativa",
  /** El rótulo de la lista de señales en «Ver detalle» (junto a su «?»). */
  TITULO: "Señales de la orden",
  SIN_DATO: "sin dato",
  /** La línea de las señales cuando se degradaron (D9), y de lo que no tiene dato en la vista principal («Sin dato: puntas, historia»). */
  sinDato: (nombres: readonly string[]): string => `Sin dato: ${nombres.join(", ")}`,
  /** Los nombres de las señales en las líneas de «sin dato». */
  NOMBRE: { dividendo: "dividendo", comision: "comisión", "no-perder": "para no perder", "ganancia-real": "ganancia real", historia: "historia", tendencia: "tendencia", puntas: "puntas", escenarios: "escenarios" },
  /** El nombre de la señal con su motivo, para la línea del final del detalle: «puntas, no las escribió». */
  conMotivo: (nombre: string, motivo: string): string => `${nombre}, ${motivo}`,
  /** Cuando las señales se degradaron no hay nombres que decir: una sola línea. */
  DEGRADADAS: "Sin dato: las señales",
  // ---- señal 1 · dividendo
  /** La forma larga del detalle del boceto (D3), con el rótulo «Dividendo: » de todas las líneas: «Dividendo: fecha ex 15-dic-2026, en 8 días; pago 29-dic-2026. $ 420 por acción, $ 50.400 por sus 120. Si compra antes de la fecha ex, lo recibe.» */
  dividendo: (dias: number, fechaEx: string, fechaPago: string, porAccion: string, total: string, acciones: string, enDolares: boolean, antes: string): string =>
    `Dividendo: fecha ex ${fechaEx}, en ${dias} ${dias === 1 ? "día" : "días"}; pago ${fechaPago}. ${porAccion} por acción, ${total} por sus ${acciones}${enDolares ? ", en dólares y sin convertir" : ""}. ${antes}`,
  DIVIDENDO_VENDE_ANTES: "Si vende antes de la fecha ex, no lo recibe.",
  DIVIDENDO_COMPRA_ANTES: "Si compra antes de la fecha ex, lo recibe.",
  DIVIDENDO_POR_VERIFICAR: "Con una orden de hoy, está por verificar si lo recibe.",
  // ---- señal 2 · comisión
  comision: (total: string, porcentaje: string): string => `Comisión (tarifa de Trii): ${total}, ${porcentaje} de la orden`,
  /** El texto de la comisión del dueño en la vista (D7): sale de la señal 2. */
  COMISION_TARIFA: "calculada con su tarifa de Trii",
  COMISION_SIN_DATO: "sin dato",
  // ---- señal 3 · para no perder (la línea del detalle; la de la vista principal es de textos.ts)
  noPerder: (precio: string, porcentaje: string): string => `Para no perder: vender sobre ${precio} (${porcentaje})`,
  // ---- señal 4 · ganancia real
  NO_APLICA_EN_COMPRA: "Ganancia real: no aplica en una compra",
  gananciaReal: (monto: string, costoPromedio: string): string => `Ganancia real ${monto} · costo promedio ${costoPromedio} por acción, ya con comisiones`,
  perdidaReal: (monto: string, costoPromedio: string): string => `Pérdida real ${monto} · costo promedio ${costoPromedio} por acción, ya con comisiones`,
  SIN_GANANCIA_NI_PERDIDA: (costoPromedio: string): string => `Sin ganancia ni pérdida · costo promedio ${costoPromedio} por acción, ya con comisiones`,
  // ---- señal 5 · historia (E3b (a), textos autorizados por Fábrica Inv, 17-12). Las cifras llegan ya escritas; la señal solo dice lo que se calculó.
  /** La palabra en negrita con la que empieza el detalle de la 5 (en el aviso de la vista principal es «Precio:», `PALABRA_AVISO`). */
  PALABRA_DETALLE_HISTORIA: "Historia:",
  /** Aviso del precio cerca de un extremo del año: «Precio: a 2,5 % del máximo del año». La cifra es el valor absoluto de la distancia. */
  avisoHistoria: (distancia: string, extremo: "MAXIMO" | "MINIMO"): string => `Precio: a ${distancia} del ${extremo === "MAXIMO" ? "máximo" : "mínimo"} del año`,
  /** Aviso con el precio fuera del rango del año: sin cifra. */
  AVISO_SOBRE_EL_MAXIMO: "Precio: sobre el máximo del año",
  AVISO_BAJO_EL_MINIMO: "Precio: bajo el mínimo del año",
  /** Cada lado del detalle de la 5: la distancia al extremo, o que el precio queda fuera del rango. */
  aDelMaximo: (distancia: string): string => `a ${distancia} del máximo`,
  aDelMinimo: (distancia: string): string => `a ${distancia} del mínimo`,
  SOBRE_EL_MAXIMO: "sobre el máximo",
  BAJO_EL_MINIMO: "bajo el mínimo",
  /** El detalle de la 5: «Historia: máximo de 52 semanas $ 16.900, mínimo $ 12.100; el precio de la orden está a 2,5 % del máximo y a 31 % del mínimo · 231 cierres · media de 50 $ 15.200, media de 200 $ 14.800». Las medias solo salen aquí y no avisan. */
  historia: (maximo: string, minimo: string, delMaximo: string, delMinimo: string, cierres: number, media50: string, media200: string): string =>
    `Historia: máximo de 52 semanas ${maximo}, mínimo ${minimo}; el precio de la orden está ${delMaximo} y ${delMinimo} · ${cierres} cierres · media de 50 ${media50}, media de 200 ${media200}`,
  /** El umbral de la 5, al final de su línea de detalle. */
  AVISA_A_MENOS_DE: (umbral: string): string => ` · avisa a menos de ${umbral}`,
  // ---- señal 6 · tendencia
  tendencia: (sentido: "SUBE" | "BAJA" | "IGUAL", diferencia: string, volatilidad: string): string =>
    `Tendencia: la media de 50 cierres ${sentido === "IGUAL" ? "es igual a la de 200" : `está ${diferencia} ${sentido === "SUBE" ? "sobre" : "bajo"} la de 200`} · volatilidad del mes ${volatilidad}`,
  noVerificados: (n: number, m: number): string => `${n} de los ${m} cierres que usa la tendencia no están verificados`,
  // ---- señal 7 · puntas
  /** E3b (a) · la banda del precio de trii no se revisó (no hay precio escrito por el dueño): se dice al final de la línea, con aviso o sin él. Con la banda revisada no se agrega nada. */
  SIN_PRECIO_TRII: " · sin precio de trii: no se revisó la banda",
  puntas: (compra: string, venta: string, diferencia: string, porcentaje: string): string => `Puntas: compra ${compra}, venta ${venta}, diferencia ${diferencia} (${porcentaje})`,
  // ---- señal 8 · escenarios (E3b (b) · B5, textos aprobados por Fábrica Inv, 18-12). Informativa, sin umbral; las cifras llegan ya escritas. Nunca «peor» ni «mejor»: el signo del 5 % más bajo se dice en palabras.
  /** El plazo como se dice: «1 mes», «3 meses». */
  plazoMeses: (meses: number): string => (meses === 1 ? "1 mes" : `${meses} meses`),
  /** El comienzo de la línea de la 8: la COMPRA mide contra el precio para no perder; la VENTA, contra lo que recibe hoy. */
  escenariosCompra: (referencia: string): string => `Escenarios: probabilidad de estar sobre ${referencia}`,
  escenariosVenta: (referencia: string): string => `Escenarios: probabilidad de recibir más que hoy (${referencia})`,
  /** Cada plazo con dato: «1 mes: 48 %; en el 5 % de los casos más bajos, pérdida de $ 21.300». Los plazos y el comienzo se unen con « · ». */
  plazoEscenario: (plazo: string, probabilidad: string, cincoPorCiento: string): string => `${plazo}: ${probabilidad}; en el 5 % de los casos más bajos, ${cincoPorCiento}`,
  /** Un plazo sin historia suficiente: lo que hay y lo que hace falta salen del valor. */
  plazoInsuficiente: (plazo: string, cierres: string, minimo: string): string => `${plazo}: ${S_INSUFICIENTE(cierres, minimo)}`,
  /** Solo el texto del plazo insuficiente, sin el plazo (la sección «Probabilidad» lo lleva como rótulo de la fila). */
  historiaInsuficientePlazo: (cierres: string, minimo: string): string => S_INSUFICIENTE(cierres, minimo),
  unirEscenarios: (partes: readonly string[]): string => partes.join(" · "),
  /** El 5 % más bajo de una COMPRA: la ganancia neta, con su signo en palabras. */
  perdidaEn5: (monto: string): string => `pérdida de ${monto}`,
  gananciaEn5: (monto: string): string => `ganancia de ${monto}`,
  SIN_GANANCIA_NI_PERDIDA_EN_5: "sin ganancia ni pérdida",
  /** El 5 % más bajo de una VENTA: la diferencia con lo que recibe hoy. */
  menosQueHoyEn5: (monto: string): string => `${monto} menos que hoy`,
  masQueHoyEn5: (monto: string): string => `${monto} más que hoy`,
  IGUAL_QUE_HOY_EN_5: "igual que hoy",
  // los motivos de «sin dato» de la 8 (cinco, distintos entre sí y de cualquier otro estado)
  historiaInsuficienteEscenarios: (plazo: string, minimo: number): string => `historia insuficiente para ${plazo}: menos de ${minimo} cierres`,
  SIN_CIERRES: "la especie no tiene cierres guardados",
  OCUPADO: "el cálculo estaba ocupado en ese momento",
  SIN_REFERENCIA_ESCENARIOS: "sin precio de referencia para esta orden",
  NO_CALCULADA: "el cálculo con la historia falló en esta simulación",
  // ---- E3' · T6 · los avisos (spec §1b) y el detalle con umbral (B4). Textos fijados por Fábrica (09-12, 11:20:16), con SIN_UMBRALES.
  /** La palabra en negrita con la que empieza cada aviso. */
  PALABRA_AVISO: { dividendo: "Dividendo:", comision: "Comisión:", historia: "Precio:", puntas: "Puntas:" },
  /** Aviso del dividendo: «Dividendo: fecha ex en 8 días (17-jun-2027 · $ 420 por acción)»; en una venta, la frase de la spec (:49). */
  avisoDividendo: (dias: number, fechaEx: string, porAccion: string, vendeAntes: boolean): string =>
    `Dividendo: fecha ex en ${dias} ${dias === 1 ? "día" : "días"} (${fechaEx} · ${porAccion} por acción)${vendeAntes ? "; si vende antes, no lo recibe" : ""}`,
  /** Aviso y detalle de la comisión cuando pasa el umbral (B4): «Comisión: 1,63 % de la orden; desde 99 acciones baja del 1 %». */
  avisoComisionDesde: (porcentaje: string, acciones: string, umbral: string): string => `Comisión: ${porcentaje} de la orden; desde ${acciones} acciones baja del ${umbral}`,
  avisoComisionNunca: (porcentaje: string, umbral: string): string => `Comisión: ${porcentaje} de la orden; con ninguna cantidad baja del ${umbral}`,
  /** Detalle de la comisión cuando no pasa el umbral (B4): «Comisión (tarifa de Trii): $ 164, 0,60 % de la orden · avisa sobre 1 %». */
  comisionSinAviso: (total: string, porcentaje: string, umbral: string): string => `Comisión (tarifa de Trii): ${total}, ${porcentaje} de la orden · avisa sobre ${umbral}`,
  /** El umbral de las otras dos, al final de su línea de detalle. */
  AVISA_DIAS: (dias: string): string => ` · avisa con ${dias} ${dias === "1" ? "día" : "días"} o menos`,
  AVISA_SOBRE: (umbral: string): string => ` · avisa sobre ${umbral}`,
  PASA_DEL: (umbral: string): string => `; pasa del ${umbral}`,
  /** La línea de la vista principal con la tabla a la vista y ningún aviso (spec §1b); con lo sin dato en la misma línea. */
  SIN_AVISOS: "Sin avisos",
  sinAvisosConSinDato: (nombres: readonly string[]): string => `Sin avisos · sin dato: ${nombres.join(", ")}`,
  // ---- los motivos de «sin dato», en palabras (VB de Fábrica, 10:50)
  SIN_DECRETO_CON_POSICION: "sin decreto registrado",
  SIN_DECRETO_SIN_POSICION: "decretos no cargados",
  PROXIMA_EX_SIN_EFECTIVO: "la próxima fecha ex no trae dividendo en efectivo",
  FALTA_TARIFA_TRII: "falta la tarifa de Trii",
  TARIFA_INVIABLE: "la tarifa se come todo el valor de la orden",
  AJUSTE_NO_CIERRA: "no se pudo calcular el precio",
  COSTO: "no hay costo de la posición",
  CANTIDAD_SOBRE_LO_TENIDO: "la orden vende más acciones de las que tiene",
  FALTA_TARIFA_GANANCIA: "falta la tarifa de compra o de venta de Trii",
  historiaInsuficiente: (minimo: number): string => `historia insuficiente: menos de ${minimo} cierres`,
  /** E3b (a) · la 5 mide la ventana de un año, no la serie entera: su texto es propio y no comparte constante con la 6 (`historiaInsuficiente`). */
  historiaInsuficienteAnual: (minimo: number, dias: number): string => `historia insuficiente: menos de ${minimo} cierres en ${dias} días`,
  /** Fijado por Fábrica (09-12, 11:20:16) con los textos de T6. */
  SIN_UMBRALES: "no hay umbrales configurados",
  PUNTAS_NO_ESCRITAS: "no las escribió",
  FALTA_UNA: "escribió solo una",
  NO_VALIDA: "no son válidas, se ignoraron",
  COMPRA_MAYOR_QUE_VENTA: "la compra es mayor que la venta, se ignoraron",
  HORA_NO_VALIDA: "la hora no es válida, se ignoraron",
  /** E3b (a) · una punta coincide con un límite de la banda del precio de trii (T4). */
  LIMITES_DE_BANDA: "límites de la banda, no son órdenes",
  /** Un motivo que este texto no conoce (la lista es cerrada, no ocurre): se dice sin inventar. */
  MOTIVO_DESCONOCIDO: "sin motivo registrado",
} as const;

/** La ayuda del «?» de las señales (Líder, 10:17): la ganancia real y qué quiere decir NO_VERIFICADO. */
export const AYUDA_SENALES: string =
  "La ganancia real se mide contra el costo promedio de sus acciones, con las comisiones. " +
  "Un cierre no verificado (NO_VERIFICADO) es historia de Yahoo, sin la verificación de la BVC: no quiere decir que algo esté mal.";
