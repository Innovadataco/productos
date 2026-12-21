// Los textos de /edicion/decretos (D1, R7): cada código que puede devolver el formulario (las reglas del CSV, la forma del pedido,
// la especie y los choques) tiene su mensaje en español, leído del código para que el mapa no se quede atrás; los campos del
// pedido tienen su etiqueta y el mensaje de un campo de cuota dice su número; ningún texto recomienda comprar ni vender; el
// campo del servidor lleva al control del formulario. Puro.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TEXTOS_DECRETOS, idDeCampo, quitarCuota, reemplazadaEl } from "@/app/edicion/decretos/textos-decretos";
import { ETIQUETAS_CAMPO, MENSAJES, mensajeDeCampo } from "@/app/edicion/textos";
import { prohibidasEn } from "../../operar/informe/lenguaje";

const SRC = new URL("../../../../src/", import.meta.url).pathname;
const fuente = (ruta: string) => readFileSync(`${SRC}${ruta}`, "utf8");

/** Los códigos que el formulario puede devolver, leídos del código que los produce. */
function codigos(): string[] {
  const decretos = fuente("datos-oficiales/decretos/filas.ts") + fuente("datos-oficiales/decretos/formulario.ts") + fuente("datos-oficiales/decretos/registrar.ts") + fuente("datos-oficiales/decretos/guardar.ts");
  const valores = fuente("importacion/trii/valores.ts");
  const pedido = fuente("app/edicion/decretos/pedido-decretos.ts");
  const todos = [
    ...decretos.matchAll(/malV(?:<[^>]*>)?\("([A-Z_]+)"\)/g), ...decretos.matchAll(/codigo: "([A-Z_]+)"/g), ...decretos.matchAll(/"(ESPECIE_[A-Z_]+)"/g),
    ...decretos.matchAll(/ErrorDecretos\("([A-Z_]+)"/g), ...decretos.matchAll(/leerFijo\("[^"]*", "([A-Z_]+)"\)/g),
    // De los lectores de valores de Trii, solo los que usan las reglas de los decretos (el resto es de las órdenes).
    ...valores.matchAll(/codigo: "(NEMOTECNICO_FORMATO|FECHA_FORMATO|FECHA_INVALIDA|NUMERO_FORMATO|NUMERO_PRECISION|NUMERO_RANGO)"/g),
    ...pedido.matchAll(/anotar\([^,()]+, "([A-Z_]+)"\)/g),
  ].map((m) => m[1]!);
  return [...new Set(todos)].sort();
}

describe("mensajes de los códigos de decretos", () => {
  it("el recorrido encuentra los códigos (control positivo)", () => {
    const c = codigos();
    for (const esperado of ["NUMERO_FORMATO", "VALOR_NO_POSITIVO", "FECHA_FORMATO", "FECHAS_INCOHERENTES", "MONEDA_NO_ADMITIDA", "REFERENCIA_NO_OFICIAL", "NOTA_OBLIGATORIA", "NOTA_SOLO_ANULADA", "CUOTAS_VACIAS", "CUOTAS_DEMASIADAS", "DECRETO_REPETIDO", "CONFLICTO_CONCURRENTE", "CADENA_ROTA", "ESPECIE_NO_REGISTRADA"]) {
      expect(c, esperado).toContain(esperado);
    }
  });

  it("cada código del formulario tiene su mensaje (y los del propio formulario, también)", () => {
    for (const c of [...codigos(), "ESPECIE_SIN_ELEGIR", "CUOTA_SIN_ELEGIR"]) expect(MENSAJES[c], c).toEqual(expect.any(String));
  });

  it("D-042 · los dos códigos nuevos de la referencia están en el recorrido del código y tienen su mensaje, que no repite ningún dominio", () => {
    const c = codigos();
    for (const nuevo of ["REFERENCIA_FUERA_DEL_EMISOR", "EMISOR_SIN_DOMINIO"]) {
      expect(c, nuevo).toContain(nuevo);
      expect(MENSAJES[nuevo], nuevo).toEqual(expect.any(String));
      expect(MENSAJES[nuevo], nuevo).not.toMatch(/ficticio|https?:|\.test\b|\.com\b|CEO/);
    }
    expect(MENSAJES["REFERENCIA_FUERA_DEL_EMISOR"]).toMatch(/emisor/i);
    expect(MENSAJES["EMISOR_SIN_DOMINIO"]).toMatch(/dominio/i);
    // El código cubre también un dominio guardado inválido: el texto dice «falta o no es válido» y no manda a «registrar primero» lo que puede estar registrado.
    expect(MENSAJES["EMISOR_SIN_DOMINIO"]).toMatch(/falta o no es válido/);
    expect(MENSAJES["EMISOR_SIN_DOMINIO"]).not.toMatch(/registre primero|no tiene dominio/i);
    expect(mensajeDeCampo({ campo: "referencia", codigo: "EMISOR_SIN_DOMINIO" })).toBe(`Referencia oficial: ${MENSAJES["EMISOR_SIN_DOMINIO"]}`);
  });

  it("D-042 · el mensaje de REFERENCIA_NO_OFICIAL ya no dice que solo valen la SFC o la BVC: nombra la página del emisor de la especie", () => {
    expect(MENSAJES["REFERENCIA_NO_OFICIAL"]).toMatch(/emisor/i);
    expect(MENSAJES["REFERENCIA_NO_OFICIAL"]).toMatch(/SFC/);
    expect(MENSAJES["REFERENCIA_NO_OFICIAL"]).toMatch(/BVC/);
    expect(MENSAJES["REFERENCIA_NO_OFICIAL"]).toMatch(/https/);
    expect(MENSAJES["REFERENCIA_NO_OFICIAL"]).toMatch(/sfc:radicado/);
  });

  it("DIV-USD · el mensaje de moneda no admitida dice que se admiten pesos y dólares", () => {
    expect(MENSAJES["MONEDA_NO_ADMITIDA"]).toBe("Solo se registran decretos en pesos (COP) o en dólares (USD).");
  });

  it("los mensajes no repiten valores ni mandan a nadie a «avisar al CEO»", () => {
    for (const c of codigos()) expect(MENSAJES[c], c).not.toMatch(/CEO|\$\{/);
  });

  it("los campos del pedido tienen etiqueta y la cuota dice su número", () => {
    for (const campo of ["especie", "tipo", "fechaAnuncio", "moneda", "referencia", "nota"]) expect(ETIQUETAS_CAMPO[campo], campo).toEqual(expect.any(String));
    expect(mensajeDeCampo({ campo: "referencia", codigo: "REFERENCIA_NO_OFICIAL" })).toBe(`Referencia oficial: ${MENSAJES["REFERENCIA_NO_OFICIAL"]}`);
    expect(mensajeDeCampo({ campo: "cuota2.fechaEx", codigo: "FECHAS_INCOHERENTES" })).toBe(`Cuota 2 · Fecha ex: ${MENSAJES["FECHAS_INCOHERENTES"]}`);
    expect(mensajeDeCampo({ campo: "cuota12.valorPorAccion", codigo: "VALOR_NO_POSITIVO" })).toBe(`Cuota 12 · Valor por acción: ${MENSAJES["VALOR_NO_POSITIVO"]}`);
    expect(mensajeDeCampo({ campo: "cuota1.nota", codigo: "NOTA_OBLIGATORIA" })).toBe(`Cuota 1 · Nota de anulación: ${MENSAJES["NOTA_OBLIGATORIA"]}`);
    expect(mensajeDeCampo({ campo: "cuotas", codigo: "CUOTAS_VACIAS" })).toBe(`Cuotas: ${MENSAJES["CUOTAS_VACIAS"]}`);
  });
});

const T = TEXTOS_DECRETOS as Record<string, string>;

describe("textos de /edicion/decretos", () => {
  it("los del mockup aprobado, tal cual", () => {
    expect(TEXTOS_DECRETOS).toMatchObject({
      EYEBROW: "/edicion/decretos · solo el dueño", REGISTRAR: "Registrar un decreto de dividendo", GUARDAR: "Guardar como versión nueva", AGREGAR: "Agregar cuota", QUITAR: "Quitar",
      HASTA: "Hasta 12 cuotas por decreto.", NADA_SE_SOBRESCRIBE: "Nada se sobrescribe: guardar crea la versión siguiente y retira la anterior.", HISTORIAL: "Historial de versiones",
      NOTA_ANULACION: "Nota de anulación (obligatoria)", NOTA_ANULACION_EJEMPLO: "Explique por qué anula este decreto", ANULAR: "Anular", GUARDADA: "Guardada",
    });
    expect(reemplazadaEl("20-ene-2027")).toBe("Reemplazada el 20-ene-2027");
  });

  it("el texto de «Quitar cuota N» y el motivo de la cuota única", () => {
    expect(T.QUITAR_UNICA).toBe("Un decreto lleva al menos una cuota.");
    expect(quitarCuota(3)).toBe("Quitar cuota 3");
  });

  it("la nota que decía que «Por» no existe hoy ya no está", () => {
    expect(JSON.stringify(TEXTOS_DECRETOS)).not.toMatch(/no existe hoy|decide el dueño/);
  });

  it("ningún texto ni mensaje recomienda comprar ni vender (con control positivo)", () => {
    const todos = [...Object.values(TEXTOS_DECRETOS), ...codigos().map((c) => MENSAJES[c] ?? ""), MENSAJES["ESPECIE_SIN_ELEGIR"] ?? "", MENSAJES["CUOTA_SIN_ELEGIR"] ?? ""];
    expect(todos.length).toBeGreaterThan(60);
    for (const t of todos) expect(prohibidasEn(t), t).toEqual([]);
    expect(prohibidasEn("Compre antes de la fecha ex")).not.toEqual([]);
  });

  it("cada campo del servidor lleva al control del formulario (y lo que no es de un control, a ninguno)", () => {
    expect(idDeCampo("especie")).toBe("decreto-especie");
    expect(idDeCampo("fechaAnuncio")).toBe("decreto-fecha-anuncio");
    expect(idDeCampo("referencia")).toBe("decreto-referencia");
    expect(idDeCampo("cuota3.valorPorAccion")).toBe("decreto-cuota-3-valor");
    expect(idDeCampo("cuota3.fechaEx")).toBe("decreto-cuota-3-ex");
    expect(idDeCampo("cuota12.fechaPago")).toBe("decreto-cuota-12-pago");
    for (const campo of ["cuerpo", "cuotas", "cuota3.versionBase", "cuota1.anulada", "raro"]) expect(idDeCampo(campo), campo).toBeUndefined();
  });
});
