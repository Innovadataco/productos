import { describe, expect, test } from "vitest";
import { limpiarTexto, type Persona } from "@/clasificador/limpiar";

const PERSONA: Persona = {
  alias: ["Evaristo", "Evaristo Monteluna", "don Évar"],
  cuentas: ["@cuenta_ejemplo"],
};
const limpiar = (texto: string, persona: Persona = PERSONA) => limpiarTexto(texto, persona);

describe("«@» iniciales", () => {
  test("quita uno", () => {
    expect(limpiar("@otra_cuenta qué demora")).toEqual({
      texto: "qué demora",
      usuariosIniciales: ["otra_cuenta"],
      mencionaALaPersona: false,
    });
  });

  test.each([
    "@uno @dos @tres hola",
    "@uno@dos@tres hola",
    "  @uno\u00a0\u3000@dos\n\t@tres hola",
    ".@uno @dos @tres hola",
    ". @uno, @dos: @tres hola",
    "＠uno ＠dos @@tres hola",
    "\u200b@uno \u2066@dos \ufeff@tres hola",
  ])("quita varios: %j", (texto) => {
    expect(limpiar(texto)).toMatchObject({ texto: "hola", usuariosIniciales: ["uno", "dos", "tres"] });
  });

  test("la cuenta propia entre los iniciales cuenta como mención, sin distinguir mayúsculas", () => {
    expect(limpiar("@uno @Cuenta_Ejemplo gracias")).toMatchObject({ texto: "gracias", mencionaALaPersona: true });
  });

  test("un texto que queda vacío devuelve cadena vacía", () => {
    expect(limpiar("@uno @dos  ")).toMatchObject({ texto: "", usuariosIniciales: ["uno", "dos"] });
    expect(limpiar("")).toEqual({ texto: "", usuariosIniciales: [], mencionaALaPersona: false });
  });
});

describe("«@» interiores", () => {
  test("pasan a «[cuenta]», sin comerse la puntuación", () => {
    expect(limpiar("pregunte a @uno, a (＠dos) y a @@tres.").texto).toBe("pregunte a [cuenta], a ([cuenta]) y a [cuenta].");
  });

  test("la cuenta propia interior pasa a «[persona]» y cuenta como mención; las demás, a «[cuenta]»", () => {
    expect(limpiar("ojo con ＠CUENTA_EJEMPLO y @otra")).toMatchObject({
      texto: "ojo con [persona] y [cuenta]",
      mencionaALaPersona: true,
    });
  });

  test("otra cuenta parecida no cuenta como mención", () => {
    expect(limpiar("ojo con @cuenta_ejemplo_2").mencionaALaPersona).toBe(false);
  });

  test("una «@» suelta se queda", () => {
    expect(limpiar("nos vemos @ las 5").texto).toBe("nos vemos @ las 5");
  });
});

describe("enlaces y correos", () => {
  test.each(["com", "co"])("la cuenta propia seguida de «.%s» es una mención, no un dominio", (final) => {
    expect(limpiar(`ojo @cuenta_ejemplo.${final} ya`)).toMatchObject({
      texto: `ojo [persona].${final} ya`,
      mencionaALaPersona: true,
    });
  });

  test("«.@usuario.Palabra» no es un correo: sigue siendo un «@» inicial", () => {
    expect(limpiar(".@otra.Gracias")).toMatchObject({ texto: ".Gracias", usuariosIniciales: ["otra"] });
  });

  test("un dominio con guion bajo pasa entero a «[enlace]»", () => {
    expect(limpiar("vea mi_sitio.com hoy").texto).toBe("vea [enlace] hoy");
  });

  test.each([
    "https://x.example/otra_cuenta/status/123",
    "HTTP://x.example/otra_cuenta",
    "www.ejemplo.example/otra_cuenta",
    "x.com/otra_cuenta/status/123",
    "X.COM/otra_cuenta",
    "t.co/AbC123",
    "ejemplo.com",
    "https://usuario@ejemplo.example/ruta",
  ])("el enlace %s pasa a «[enlace]»", (enlace) => {
    expect(limpiar(`mire ${enlace} ya`)).toMatchObject({ texto: "mire [enlace] ya", mencionaALaPersona: false });
  });

  test("un enlace pegado al texto y con puntuación al final conserva los signos", () => {
    expect(limpiar("mire:https://a.example/b?c=1). Fin").texto).toBe("mire:[enlace]). Fin");
    expect(limpiar("¿vio ejemplo.co?").texto).toBe("¿vio [enlace]?");
  });

  test.each([
    "ana.perez+x@correo.example",
    "ana.co@correo.example",
    "cuenta_ejemplo@sub.dominio.example",
    "ana＠correo.example",
  ])("el correo %s pasa entero a «[cuenta]»", (correo) => {
    expect(limpiar(`escriba a ${correo}.`).texto).toBe("escriba a [cuenta].");
  });

  test("un correo al inicio no se toma como «@» inicial", () => {
    expect(limpiar("ana@correo.example no responde")).toMatchObject({
      texto: "[cuenta] no responde",
      usuariosIniciales: [],
    });
  });

  test("una frase sin espacio tras el punto no es un enlace", () => {
    expect(limpiar("Muy mal.Pero bueno, etc.y ya. Son 3.500 pesos").texto).toBe(
      "Muy mal.Pero bueno, etc.y ya. Son 3.500 pesos",
    );
  });
});

describe("alias", () => {
  test.each(["Evaristo Monteluna", "EVARISTO MONTELUNA", "evarísto  montelúna", "Evaristo\nMonteluna"])(
    "«%s» pasa entero a «[persona]», el alias más largo primero",
    (nombre) => {
      expect(limpiar(`que responda ${nombre}, ya`)).toMatchObject({
        texto: "que responda [persona], ya",
        mencionaALaPersona: true,
      });
    },
  );

  test("sin tildes encuentra un alias con tilde", () => {
    expect(limpiar("saludos, Don Evar!").texto).toBe("saludos, [persona]!");
  });

  test("un texto en forma descompuesta también se reconoce", () => {
    expect(limpiar("hola don E\u0301var").texto).toBe("hola [persona]");
  });

  test("un carácter invisible en medio del nombre no lo esconde", () => {
    expect(limpiar("hola Eva\u200bris\u200dto").texto).toBe("hola [persona]");
  });

  test.each(["Evaristos", "preEvaristo", "Evaristo2", "Evaristo_x", "Evaristoñ"])(
    "solo como palabra completa: «%s» queda igual",
    (palabra) => {
      expect(limpiar(`vi a ${palabra}`)).toMatchObject({ texto: `vi a ${palabra}`, mencionaALaPersona: false });
    },
  );

  test("dentro de un hashtag con separación sí se cambia", () => {
    expect(limpiar("#Evaristo responda").texto).toBe("#[persona] responda");
  });

  test("alias vacíos o con signos de expresión regular no rompen nada", () => {
    const persona: Persona = { alias: ["", "   ", "E. (Monte)"], cuentas: ["", "@"] };
    expect(limpiar("hola E. (Monte) y EX (Monte)", persona).texto).toBe("hola [persona] y EX (Monte)");
    expect(limpiar("hola @uno y ya", persona).mencionaALaPersona).toBe(false);
  });

  test("un alias igual a un marcador no daña los marcadores propios", () => {
    const persona: Persona = { alias: ["cuenta"], cuentas: [] };
    expect(limpiar("la cuenta de @uno", persona).texto).toBe("la [persona] de [cuenta]");
  });
});

describe("marcadores escritos por terceros", () => {
  test.each([
    ["[persona]", "(persona)"],
    ["[ Cuenta ]", "( Cuenta )"],
    ["［persona］", "(persona)"],
    ["【ENLACE】", "(ENLACE)"],
    ["[per\u200bsona]", "(persona)"],
    ["[ｐｅｒｓｏｎａ]", "(ｐｅｒｓｏｎａ)"],
    ["[[persona]]", "[(persona)]"],
  ])("«%s» no pasa por marcador nuestro", (escrito, esperado) => {
    expect(limpiar(`dijo ${escrito} hoy`)).toMatchObject({ texto: `dijo ${esperado} hoy`, mencionaALaPersona: false });
  });

  test("otros corchetes se respetan", () => {
    expect(limpiar("nota [sic] y [1]").texto).toBe("nota [sic] y [1]");
  });
});

describe("lo que no se toca", () => {
  test("emojis, hashtags, tildes y signos quedan igual", () => {
    const texto = "¡Qué «maravilla»! 👨‍👩‍👧 🇨🇴 👍🏽 #Puntualidad ¿sí? ñandú… $3.500 <b>&amp;</b> 100%";
    expect(limpiar(texto).texto).toBe(texto);
  });

  test("devuelve objetos congelados y no cambia la persona recibida", () => {
    const persona = { alias: ["b", "Evaristo"], cuentas: ["@cuenta_ejemplo"] };
    const salida = limpiar("@uno hola", persona);
    expect(Object.isFrozen(salida)).toBe(true);
    expect(Object.isFrozen(salida.usuariosIniciales)).toBe(true);
    expect(persona).toEqual({ alias: ["b", "Evaristo"], cuentas: ["@cuenta_ejemplo"] });
  });
});

describe("textos adversos de 100.000 caracteres", () => {
  const LARGO = 100_000;
  const repetir = (trozo: string) => trozo.repeat(Math.ceil(LARGO / trozo.length));

  test.each([
    "@", "＠", "a", "a.", "a@", "a@a.", "-", "a-", ".", ". ", " ", "[", "[ ", "www.", "http://", "@a ", ".@",
    "Evaristo ", "E\u0301", "\u0301", "don ", "https://a.example/)))))",
  ])("termina a tiempo con %j repetido", (trozo) => {
    const inicio = performance.now();
    limpiar(repetir(trozo));
    limpiar(`${repetir(trozo)}!x`);
    expect(performance.now() - inicio).toBeLessThan(3_000);
  });
});
