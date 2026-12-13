/**
 * D-038 · los textos de /operar que ve el DUEÑO, porque su «Simular» se guarda con un número (la familia sigue con los de
 * `textos-simulador.ts`: para ella no se guarda). Sin imports: los usa el componente de cliente. Bajo el candado de lenguaje de /operar.
 */
export const TEXTOS_SIMULADOR_DUENO = {
  INTRO: "Escriba la operación que piensa e Inversiones calcula con sus datos lo que pagaría o recibiría, el precio para no perder y la probabilidad a 3 meses. Cada simulación queda guardada con un número para revisarla después. No se envía ninguna orden.",
  AYUDA_PRECIO_ACTUAL:
    "El precio que ve en trii Pro, como lo muestra trii (2.345,5 o $ 2.345,5), con o sin $. Si el campo trae un precio, de Yahoo o escrito por usted, la especie se valora a ese precio y no al último cierre; se guarda con la simulación. Si lo deja vacío, se valora al último cierre. Hasta un millón de pesos y dos decimales.",
  AYUDA_PUNTA:
    "La compra y la venta que ve en trii, como los muestra trii (1.295 y 1.305,5, con o sin $); la compra no puede ser mayor que la venta. Con ellas se dice el spread y su costo, aparte de la comisión; se guardan con la simulación.",
  /** La caja, con su fuente (Líder, 04-12), en la pestaña práctica del dueño. */
  CAJA_ESCRITA: "Caja: saldo que usted escribió",
  CAJA_AV: "Caja: certificación de A&V del",
  CAJA_SIN_CERTIFICACION: "Caja: sin certificación de A&V, se toma 0",
  /** R5b (D6): el precio verificado de Yahoo; «cuando» es «de las 15:26» (mismo día) o «del 25-mar-2027 14:00 COT» (otro día). */
  NOTA_ESCENARIOS_YAHOO: "Los escenarios a 12 meses parten de la historia de cierres; el precio de Yahoo solo cuenta en el valor de partida si la especie no tiene historia de cierres.",
  VALORADO_YAHOO: "Valorado con el precio de Yahoo",
  PRECIO_YAHOO: "Precio de Yahoo",
  PRECIO_YAHOO_MINUSCULA: "precio de Yahoo",
  ORIGEN_YAHOO: "el precio de Yahoo",
} as const;
