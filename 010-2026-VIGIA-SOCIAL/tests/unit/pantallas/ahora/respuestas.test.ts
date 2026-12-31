/** La vitrina contesta el catálogo con las cifras que se están viendo. */
import { expect, test } from "vitest";
import { CASOS_DEL_CONTRATO, DATOS_ALERTA, DATOS_CALMA, VITRINA } from "@/app/vitrina/ejemplos.ficticio";
import { responder } from "@/app/vitrina/respuestas.ficticio";
import type { DatosAhora, EstadoAhora } from "@/pantallas/contrato/ahora";

const datosDe = (estado: EstadoAhora) => (estado as Extract<EstadoAhora, { tipo: "listo" }>).datos;
const opcion = (opcionId: string) => ({ origen: "opcion", opcionId, texto: "¿?" }) as const;

test.each<[string, DatosAhora, string]>([
  ["pendientes", DATOS_CALMA, "Ahora no me falta nada por leer."],
  ["pendientes", DATOS_ALERTA, "No me falta ninguna por analizar. 2 esperan revisión de una persona."],
  ["pendientes", datosDe(CASOS_DEL_CONTRATO["sin-analizar-sin-nivel"]), "Me faltan 14 por analizar; la más vieja llegó a las 9:40."],
  ["tema:corte-de-agua", DATOS_ALERTA, "Hoy van 17 menciones en contra por ese tema."],
  ["tema:obra-del-puente", datosDe(CASOS_DEL_CONTRATO["gravedad-alta"]), "Hoy va 1 mención en contra por ese tema."],
  ["hora-pico", datosDe(CASOS_DEL_CONTRATO.respuesta), "Entre las 9:00 y las 10:00: 21 menciones, 17 en contra."],
])("«%s»", (id, datos, esperado) => {
  expect(responder(datos, opcion(id))).toBe(esperado);
});

test("la frase vieja, que daba menciones por cuentas y un consejo, ya no está", () => {
  expect(JSON.stringify(VITRINA)).not.toMatch(/Conviene|: 17 en la última hora/);
  expect(DATOS_ALERTA.mensaje.texto).toContain("17 cuentas en contra en la última hora");
});
