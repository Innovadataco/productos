/**
 * Corpus de coherencia entre etiqueta y dato (validador-v5): salidas crudas `salida-v2` INVENTADAS (paquetes FICTICIA de los
 * casos del arnés, `casosDelArnes`), por id de caso. Las negativas son textos que pasaban todas las reglas de v4 y no tienen
 * sentido; las positivas se leen bien y siguen publicando. REGLAS-SUJETO (validador-v6): REGLAS-12 repite la MISMA frase (con el sujeto del código, dos
 * reglas distintas ya no se leen igual) y el nombre repetido (R3) se prueba en el DIARIO, porque en REGLAS el nombre ya no lo cita el modelo.
 */
export const NEGATIVAS_COHERENCIA: Readonly<Record<string, string>> = {
  "REGLAS-01": "{\"frases\":[{\"segmentos\":[{\"texto\":\"La regla tocada de la especie\"},{\"ref\":\"H06\"},{\"texto\":\"de la especie\"},{\"ref\":\"H01\"},{\"texto\":\"es\"},{\"ref\":\"H01\"},{\"texto\":\".\"}]},{\"segmentos\":[{\"texto\":\"La regla sin cierre al día de la especie\"},{\"ref\":\"H13\"},{\"texto\":\"de la especie\"},{\"ref\":\"H08\"},{\"texto\":\"es\"},{\"ref\":\"H08\"},{\"texto\":\".\"}]}]}",
  "REGLAS-10": "{\"frases\":[{\"segmentos\":[{\"texto\":\"La regla tocada de la especie\"},{\"ref\":\"H06\"},{\"texto\":\"es\"},{\"ref\":\"H01\"},{\"texto\":\".\"}]},{\"segmentos\":[{\"texto\":\"La regla sin cierre al día de la especie\"},{\"ref\":\"H12\"},{\"texto\":\"es\"},{\"ref\":\"H07\"},{\"texto\":\".\"}]}]}",
  "REGLAS-11": "{\"frases\":[{\"segmentos\":[{\"texto\":\"La regla tocada de la especie\"},{\"ref\":\"H06\"},{\"texto\":\"es\"},{\"ref\":\"H06\"},{\"texto\":\".\"}]},{\"segmentos\":[{\"texto\":\"La distancia al nivel de la regla de la especie\"},{\"ref\":\"H18\"},{\"texto\":\", cerca del nivel, es\"},{\"ref\":\"H23\"},{\"texto\":\".\"}]}]}",
  "REGLAS-12": "{\"frases\":[{\"segmentos\":[{\"texto\":\"La regla tocada es\"},{\"ref\":\"H09\"},{\"texto\":\".\"}]},{\"segmentos\":[{\"texto\":\"La regla tocada es\"},{\"ref\":\"H09\"},{\"texto\":\".\"}]}]}",
  // R3 (el mismo nombre dos veces en una cláusula): en REGLAS el nombre ya no lo cita el modelo (lo escribe el código), así que su caso es del DIARIO.
  "DIARIO-01": "{\"frases\":[{\"segmentos\":[{\"texto\":\"El precio de cierre de la especie\"},{\"ref\":\"H26\"},{\"texto\":\"de la especie\"},{\"ref\":\"H26\"},{\"texto\":\"es\"},{\"ref\":\"H30\"},{\"texto\":\".\"}]}]}",
  "REGLAS-13": "{\"frases\":[{\"segmentos\":[{\"texto\":\"La regla tocada de la especie\"},{\"ref\":\"H06\"},{\"texto\":\"de la especie\"},{\"ref\":\"H01\"},{\"texto\":\"es sube.\"}]}]}",
};

export const POSITIVAS_COHERENCIA: Readonly<Record<string, string>> = {
  "REGLAS-03": "{\"frases\":[{\"segmentos\":[{\"texto\":\"La regla tocada de la especie\"},{\"ref\":\"H01\"},{\"texto\":\"es\"},{\"ref\":\"H11\"},{\"texto\":\".\"}]},{\"segmentos\":[{\"texto\":\"La distancia al nivel de la regla de la especie\"},{\"ref\":\"H01\"},{\"texto\":\", lejos del nivel, es\"},{\"ref\":\"H06\"},{\"texto\":\".\"}]}]}",
  "DIARIO-01": "{\"frases\":[{\"segmentos\":[{\"texto\":\"La ganancia sin vender es\"},{\"ref\":\"H02\"},{\"texto\":\", y la ganancia por ventas es\"},{\"ref\":\"H03\"},{\"texto\":\", pero los dividendos recibidos son\"},{\"ref\":\"H04\"},{\"texto\":\", y las comisiones pagadas son\"},{\"ref\":\"H05\"},{\"texto\":\".\"}]},{\"segmentos\":[{\"texto\":\"El precio de cierre de la especie\"},{\"ref\":\"H26\"},{\"texto\":\"es\"},{\"ref\":\"H30\"},{\"texto\":\".\"}]}]}",
  "ESCENARIOS-01": "{\"frases\":[{\"segmentos\":[{\"texto\":\"El escenario central a corto plazo quedaría en\"},{\"ref\":\"H06\"},{\"texto\":\".\"}]},{\"segmentos\":[{\"texto\":\"El escenario central a medio plazo quedaría en\"},{\"ref\":\"H10\"},{\"texto\":\".\"}]},{\"segmentos\":[{\"texto\":\"El escenario central a largo plazo quedaría en\"},{\"ref\":\"H14\"},{\"texto\":\".\"}]},{\"segmentos\":[{\"texto\":\"La probabilidad de terminar por debajo de lo aportado es\"},{\"ref\":\"H17\"},{\"texto\":\".\"}]}]}",
  "SIM-01": "{\"frases\":[{\"segmentos\":[{\"texto\":\"El peso de la especie\"},{\"ref\":\"H01\"},{\"texto\":\"queda en\"},{\"ref\":\"H02\"},{\"texto\":\", muy elevado.\"}]}],\"revisar\":[]}",
};
