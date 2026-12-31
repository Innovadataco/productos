import { describe, expect, test } from "vitest";
import { crearTemas, esListaTemas } from "@/clasificador/temas";
import { ErrorMostrable } from "@/errores";

describe("crearTemas", () => {
  test("agrega «otro» al final, también con la lista vacía", () => {
    expect(crearTemas(["servicio", "precios"]).valores).toEqual(["servicio", "precios", "otro"]);
    expect(crearTemas([]).valores).toEqual(["otro"]);
  });

  test("recorta y junta espacios, y devuelve una lista congelada", () => {
    const temas = crearTemas(["  atención   en línea "]);
    expect(temas.valores).toEqual(["atención en línea", "otro"]);
    expect(Object.isFrozen(temas)).toBe(true);
    expect(Object.isFrozen(temas.valores)).toBe(true);
  });

  test("no cambia la lista que recibe", () => {
    const entrada = [" servicio "];
    crearTemas(entrada);
    expect(entrada).toEqual([" servicio "]);
  });

  test.each([undefined, null, "servicio", 7, { 0: "servicio", length: 1 }])("rechaza lo que no es una lista: %j", (x) => {
    expect(() => crearTemas(x)).toThrow(ErrorMostrable);
  });

  test("admite 20 temas y rechaza 21", () => {
    const veinte = Array.from({ length: 20 }, (_, i) => `tema ${i}`);
    expect(crearTemas(veinte).valores).toHaveLength(21);
    expect(() => crearTemas([...veinte, "uno más"])).toThrow(ErrorMostrable);
  });

  test("admite de 2 a 40 caracteres", () => {
    expect(crearTemas(["ab", "c".repeat(40)]).valores).toHaveLength(3);
    expect(() => crearTemas(["a"])).toThrow(ErrorMostrable);
    expect(() => crearTemas(["c".repeat(41)])).toThrow(ErrorMostrable);
    expect(() => crearTemas(["    "])).toThrow(ErrorMostrable);
  });

  test.each(["precios.", "a/b", "uno\ndos", "tema {x}", "con \"comillas\"", "[cuenta]", "precios 😀", 5, null])(
    "rechaza un tema con caracteres fuera de la lista: %j",
    (tema) => {
      expect(() => crearTemas([tema])).toThrow(ErrorMostrable);
    },
  );

  test.each([
    ["servicio", "servicio"],
    ["Atención", "atencion"],
    ["servicio al cliente", "Servicio-al-cliente"],
    ["otro"],
    ["Ótro"],
  ])("rechaza repetidos una vez normalizados: %j %j", (...temas) => {
    expect(() => crearTemas(temas)).toThrow(/repetido/);
  });

  test.each([
    "política", "politica", "partidos políticos", "elecciones", "votación", "gobierno", "ideología",
    "salud", "enfermedad", "enfermedades", "atención médica", "medicamentos", "salud mental", "discapacidad", "embarazo",
    "religión", "religion", "iglesia", "creencias religiosas", "católicos",
    "origen", "origen étnico", "etnia", "raza", "nacionalidad", "extranjeros", "inmigración", "racismo",
    "orientación sexual", "sexualidad", "homosexualidad", "lgbti", "identidad de género", "gays",
    "delitos", "delincuencia", "crimen", "fraude", "antifraude", "corrupción", "corrupcion", "anti-corrupción",
    "estafas", "robos", "hurto", "soborno", "acoso", "violencia", "lavado de activos", "narcotráfico", "líos penales",
    "CORRUPCIÓN",
  ])("rechaza la categoría prohibida: %s", (tema) => {
    expect(() => crearTemas([tema])).toThrow(/no permitida/);
  });

  test.each([
    "servicio al cliente", "precios", "puntualidad", "seguridad vial", "originalidad", "saludos", "hospitalidad",
    "medición de tiempos", "robots de atención", "orientación al cliente", "lavado de vehículos", "generosidad",
    "tráfico", "derechos del viajero", "discriminación de tarifas", "penalización", "razones de cambio",
  ])("no rechaza el tema legítimo: %s", (tema) => {
    expect(crearTemas([tema]).valores).toContain(tema);
  });

  // Uno por raíz: a cada ejemplo lo atrapa su raíz, para que quitarla ponga una prueba en rojo.
  test.each(["politicos", "religioso", "corruptela", "fraudulento", "delito", "delincuentes", "homosexuales", "homosexismo", "bisexismo", "heterosexismo", "transexismo", "sexual", "narcos", "electorado", "ideologías", "candidatos", "izquierdas", "votaciones", "partidismo", "enfermeras", "medicamentos", "psiquiatría", "psicología", "discapacitados", "embarazadas", "drogadicción", "adicciones", "depresiones", "vacunas", "clínicas", "autismo", "diabetes", "iglesias", "catolicismo", "evangélicos", "cristianos", "musulmanes", "judaísmo", "creencias", "senado", "senadores", "etnias", "racismo", "racial", "xenofobia", "inmigrantes", "emigrantes", "migrantes", "extranjería", "nacionalidades", "originarios", "bisexuales", "heterosexual", "transexuales", "transgénero", "lesbianas", "lgbt", "lgtbi", "crimen", "criminales", "estafa", "sobornos", "hurtos", "ladrones", "extorsión", "secuestro", "homicidios", "asesinos", "peculado", "malversación", "violentos", "violaciones", "acoso", "abusos", "coimas", "contrabando", "maltrato", "agresión", "amenazas", "pornografía", "elección", "elecciones", "voto", "votos", "gobierno", "derecha", "salud", "saludable", "médico", "médica", "médicos", "médicas", "medicina", "medicinas", "medicinal", "mental", "sanidad", "hospital", "hospitales", "cáncer", "vih", "hiv", "sida", "aborto", "fe", "dios", "secta", "sectas", "islam", "judio", "judia", "judios", "ateo", "atea", "ateos", "ateismo", "origen", "orígenes", "raza", "razas", "sexo", "sexos", "género", "gay", "gays", "queer", "robo", "robos", "penal", "penales", "ilegal", "ilegales", "partido", "partidos", "lavado de activos", "lavado de dinero", "lavado activos", "trata de personas", "evasión fiscal", "campaña electoral", "gobierno corporativo y delitos"])("raíz prohibida: %s", (tema) => {
    expect(() => crearTemas([tema])).toThrow(/no permitida/);
  });

  test("admite «gobierno corporativo»", () => {
    expect(crearTemas(["Gobierno corporativo"]).valores).toContain("Gobierno corporativo");
  });

  test("la ñ no es una tilde: «año» y «ano» son temas distintos", () => {
    expect(crearTemas(["año", "ano"]).valores).toHaveLength(3);
  });

  test("solo vale la lista que fabricó crearTemas, no una copia", () => {
    const lista = crearTemas(["servicio"]);
    expect(esListaTemas(lista)).toBe(true);
    for (const falsa of [{ ...lista }, { valores: ["salud"] }, null, "x"]) expect(esListaTemas(falsa)).toBe(false);
  });

  test("el mensaje de error no repite el valor recibido", () => {
    expect(() => crearTemas(["secreto<>"])).toThrow(/^(?!.*secreto).*$/);
  });
});
