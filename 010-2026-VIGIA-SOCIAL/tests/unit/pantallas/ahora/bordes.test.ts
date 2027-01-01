/** Lo que se lee sin red y en los bordes de los datos. */
import { expect, test } from "vitest";
import { BORDES, LARGO_MAXIMO_DE_TEMA, type NombreBorde, TEMA_LARGO } from "@/app/vitrina/ejemplos.ficticio";
import { calcularVista } from "@/pantallas/ahora/vista";
import { pintar } from "./apoyo";

test.each<[NombreBorde, readonly string[], readonly string[]]>([
  ["sin-conexion", ["Esto es lo último que supe.", "Sin conexión. Sigo intentando.", "Intentar otra vez"], ["En alerta", "En calma", "No pude"]],
  ["sin-conexion-larga", ["Sin conexión.", "Sin noticias desde las 14:25", "Intentar otra vez"], ["En alerta", "En calma", "No pude"]],
  ["sin-respuesta-larga", ["No pude cargar la información.", "Sin noticias desde las 14:25", "Intentar otra vez"], ["En alerta", "En calma"]],
  ["cifras-grandes", ["12480 cuentas", "Faltan 20350 menciones", "10240 menciones esperan", "10110 menciones se borraron"], []],
  ["tema-largo", [TEMA_LARGO], []],
  ["cambio-de-dia", ["La lectura de X va atrasada", "Última lectura: ayer, 22:15"], ["En calma", "En alerta"]],
])("«%s»", (nombre, dice, noDice) => {
  const html = pintar(BORDES[nombre]).replaceAll("\u00a0", " ");

  for (const texto of dice) expect(html).toContain(texto);
  for (const texto of noDice) expect(html).not.toContain(texto);
});

test("el tema del ejemplo mide lo máximo que admite la base", () => {
  expect(TEMA_LARGO).toHaveLength(LARGO_MAXIMO_DE_TEMA);
});

test("sin red ni datos, la esfera no afirma ningún nivel", () => {
  expect(calcularVista(BORDES["sin-conexion-larga"]).nivel).toBeNull();
});

test("con todos los pendientes a la vez la frase se achica; con uno, no", () => {
  expect(calcularVista(BORDES["cifras-grandes"]).compacto).toBe(true);
  expect(calcularVista(BORDES["cambio-de-dia"]).compacto).toBe(false);
});
