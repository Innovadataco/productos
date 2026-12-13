/**
 * El prompt `resumen-simulacion-v3` (SIMULACION; el v2 y el v1 siguen recalculables, el v2 se vigila en `etiquetas-escenario.test.ts`): versión, hash fijado e historia (el v1
 * sigue recalculable); los tres prompts de hoy sin cambio; los moldes del texto sin deriva respecto de `moldes-simulacion.ts`;
 * los ejemplos JSON del texto pasan `validarSalida`; sin dígitos fuera de los ids de ejemplo H01 a H04 (el candado de dígitos de
 * SIMULACION se ajusta SOLO a esos cuatro: el v2 trae un ejemplo con el id del nombre y otro con el del punto, y las dos
 * referencias tienen que ser ids distintos; DIARIO y ESCENARIOS siguen con H01 solo (REGLAS v5 usa H01 a H04 como SIMULACION)); impersonal, sin consejo, sin compra ni venta.
 */
import { describe, expect, it } from "vitest";
import { ETIQUETA_RANGO } from "@/analisis/puntos/etiquetas";
import { CATALOGO } from "@/ia/catalogo";
import { TIPOS_CIEGOS } from "@/ia/contrato";
import { armarPedido, PATRON_VERSION_PROMPT } from "@/ia/generador";
import { sha256Hex } from "@/ia/hash";
import { construirPaquete } from "@/ia/paquete";
import { ESQUEMA_SALIDA_V3 } from "@/ia/prompts/esquema";
import { CLAVES_CON_MOLDE, moldeATexto, palabraDeRango } from "@/ia/prompts/moldes-simulacion";
import { HISTORIAL_SIMULACION, PROMPTS, PROMPTS_HISTORICOS_REGLAS, PROMPTS_HISTORICOS_SIMULACION, VERSIONES_PROMPT, promptDe } from "@/ia/prompts/prompts";
import { TEXTO_PROMPT_SIMULACION } from "@/ia/prompts/textos";
import { coincidencias } from "@/ia/validador/patron";
import { PATRONES_TRATO } from "@/ia/validador/patrones-redaccion";
import { validarSalida } from "@/ia/validador/validar";
import { prohibidasEn } from "../../operar/informe/lenguaje";
import { entradaSimulacion } from "../apoyo/hechos.ficticio";

const HASH_V1 = "5ce89d84dd259b7b34262359a07640c25328e1daeae4e2d69978fc90312fd3a1";
/** Los hashes del v2 (histórico) y del v3 (vigente), fijados: cambiar el texto sin subir la versión pone esta prueba en rojo. */
const HASH_V2 = "4c4cf55fdaf98da5b2741896e0a6a1da7e3a2e67f5190701ca177695a7895d40";
const HASH_V3 = "22a400fa780a722dff8d88b0ee07eb6a48834bb1f2b51caf32af51ced0e5bcc4";
/** La historia de SIMULACION: cada versión con el sha256 de su texto (se agrega, nunca se edita). */
const HISTORIA: Readonly<Record<string, string>> = { "resumen-simulacion-v1": HASH_V1, "resumen-simulacion-v2": HASH_V2, "resumen-simulacion-v3": HASH_V3 };
/** Los hashes de REGLAS y ESCENARIOS (los mismos de `tests/unit/ia/validador/prompts.test.ts`): no cambian. El DIARIO tiene su propia versión (sus pruebas de prompt la fijan) y aquí no se fija. */
const HASHES_DE_HOY = {
  REGLAS: "276f369f69801eaeecb61bb6d3262802190c56b2f642cfc6746389c2c836faa3",
  ESCENARIOS: "f3ea6626c67314fa2c9140f5033814b5dfcc171a83e9347121f8a64cda1cdd97",
} as const;

const prompt = PROMPTS.SIMULACION;
const texto = prompt.texto;

/** Los dígitos que sobran: los del texto sin los ids de ejemplo H01 a H04. */
const digitosFueraDeIds = (t: string): readonly string[] => t.replace(/H0[1-4]/g, "").match(/\p{N}/gu) ?? [];

describe("prompt resumen-simulacion-v3 · versión, hash e historia", () => {
  it("es resumen-simulacion-v3, con su hash fijado, recalculable, en la historia y congelado", () => {
    expect(VERSIONES_PROMPT.SIMULACION).toBe("resumen-simulacion-v3");
    expect(prompt.version).toBe("resumen-simulacion-v3");
    expect(prompt.version).toMatch(PATRON_VERSION_PROMPT);
    expect(prompt.hash).toBe(sha256Hex(texto));
    expect(prompt.hash).toBe(HASH_V3);
    expect(HISTORIA[prompt.version]).toBe(prompt.hash);
    expect(Object.isFrozen(prompt)).toBe(true);
    expect(promptDe("SIMULACION")).toBe(prompt);
  });

  it("el v1 queda recalculable: su texto es el de textos.ts y su hash es el de siempre", () => {
    const v1 = PROMPTS_HISTORICOS_SIMULACION["resumen-simulacion-v1"];
    expect(v1?.texto).toBe(TEXTO_PROMPT_SIMULACION);
    expect(v1?.hash).toBe(HASH_V1);
    expect(sha256Hex(TEXTO_PROMPT_SIMULACION)).toBe(HASH_V1);
    expect(v1?.version).toBe("resumen-simulacion-v1");
    expect(texto).not.toBe(TEXTO_PROMPT_SIMULACION);
    expect(Object.isFrozen(PROMPTS_HISTORICOS_SIMULACION)).toBe(true);
  });

  it("la historia exportada lleva el v1, el v2 y el v3, con los hashes fijados", () => {
    expect(HISTORIAL_SIMULACION).toEqual(HISTORIA);
    expect(Object.isFrozen(HISTORIAL_SIMULACION)).toBe(true);
  });

  it("REGLAS y ESCENARIOS no cambian (versión y hash), y el Record de prompts sigue completo (con el DIARIO)", () => {
    expect(PROMPTS_HISTORICOS_REGLAS["resumen-reglas-v3"]?.hash).toBe(HASHES_DE_HOY.REGLAS);
    expect(PROMPTS.ESCENARIOS.hash).toBe(HASHES_DE_HOY.ESCENARIOS);
    expect(PROMPTS.DIARIO.version).toBe(VERSIONES_PROMPT.DIARIO);
    expect(VERSIONES_PROMPT).toMatchObject({ REGLAS: "resumen-reglas-v6", ESCENARIOS: "resumen-escenarios-v3" });
    expect(Object.keys(PROMPTS).sort()).toEqual([...TIPOS_CIEGOS].sort());
    expect(new Set(TIPOS_CIEGOS.map((t) => PROMPTS[t].texto)).size).toBe(TIPOS_CIEGOS.length);
  });
});

describe("prompt resumen-simulacion-v3 · sin deriva respecto de los moldes", () => {
  it("cada molde de la tabla (moldeATexto) aparece literal en el texto", () => {
    for (const clave of CLAVES_CON_MOLDE) expect(texto, clave).toContain(moldeATexto(clave));
  });

  it("cada palabra de rango, con su código y su clave, aparece literal en el texto (la de ETIQUETA_RANGO, sin formas inventadas)", () => {
    for (const clave of CLAVES_CON_MOLDE) {
      for (const rango of CATALOGO.SIMULACION[clave].rangos) expect(texto, `${clave} ${rango}`).toContain(`${rango} es «${palabraDeRango(clave, rango)}»`);
    }
    for (const porRango of Object.values(ETIQUETA_RANGO)) for (const palabra of Object.values(porRango)) expect(texto, palabra as string).toContain(`«${palabra as string}»`);
  });

  it("ya no trae la lista de palabras sin clave del v1", () => {
    expect(texto).not.toMatch(/MODERADA es «moderada»; ELEVADA es «elevada»; DESPROPORCIONADA/u);
  });
});

describe("prompt resumen-simulacion-v3 · lo que dice", () => {
  it("define el punto, el nombre y el ancla, y manda no citar el ancla nunca", () => {
    expect(texto).toMatch(/Un punto es/u);
    expect(texto).toMatch(/ESPECIE_NOMBRE/u);
    expect(texto).toMatch(/REGLA_DEL_PLAN/u);
    expect(texto).toMatch(/no se cita nunca/u);
    expect(texto).toMatch(/campo especie/u);
  });

  it("explica el procedimiento por punto: el id del punto, el id de su especie, el molde y la palabra de SU rango", () => {
    expect(texto).toMatch(/Procedimiento para cada punto/u);
    expect(texto).toMatch(/dos ids distintos/u);
    expect(texto).toMatch(/palabra del rango de ESE hecho en ESA clave/u);
  });

  it("dice el reparto: cuatro frases ALTA primero, dos ítems con los que no cupieron, y nunca MEDIA o BAJA con una ALTA sin citar", () => {
    expect(texto).toMatch(/hasta cuatro frases/u);
    expect(texto).toMatch(/hasta dos ítems/u);
    expect(texto).toMatch(/ALTA primero/u);
    expect(texto).toMatch(/Nunca un punto MEDIA o BAJA en revisar mientras quede un punto ALTA sin citar/u);
    expect(texto).toMatch(/sin verbos y sin punto final/u);
  });

  it("dice el error frecuente solo en palabras: no repita la referencia del punto ni escriba otra vez «de la especie»", () => {
    expect(texto).toMatch(/no repita la referencia del punto ni escriba otra vez «de la especie»/u);
  });

  it("conserva las reglas del v1: sin cifras, sin consejo, sin predicción, vocabulario cerrado y texto plano", () => {
    const t = texto.toLowerCase();
    expect(t).toMatch(/no escriba cifras/u);
    expect(t).toMatch(/no d[eé] consejos/u);
    expect(t).toMatch(/no prediga/u);
    expect(t).toMatch(/una palabra distinta hace rechazar el resumen/u);
    expect(t).toMatch(/texto plano/u);
    expect(texto).toContain('"revisar"');
  });

  it("describe solo el estado actual: no nombra la compra, la venta, la operación, la orden, la posición, el cambio ni el antes", () => {
    expect(texto.toLowerCase()).toContain("estado actual de cada punto");
    expect(texto.toLowerCase()).not.toMatch(/compr|vend|venta|operaci[oó]n|operar|\borden|posici[oó]n|simula|acci[oó]n|cambi|atribu|\bantes\b|c[oó]mo era/u);
    expect(prohibidasEn(texto)).toEqual([]);
  });

  it("es impersonal: en tercera persona, sin dirigirse al lector y sin «usted» ni «le»", () => {
    expect(texto).toMatch(/en español de Colombia, en tercera persona, sin dirigirse al lector/u);
    expect(texto).not.toMatch(/\busted(?:es)?\b|\ble\b|\bles\b|de usted/iu);
    expect(coincidencias(texto, PATRONES_TRATO)).toEqual([]);
  });
});

describe("prompt resumen-simulacion-v3 · candado de dígitos (solo H01 a H04)", () => {
  it("sin dígitos fuera de los ids de ejemplo H01 a H04", () => {
    expect(texto).toContain('{"ref":"H01"}');
    expect(texto).toContain('{"ref":"H02"}');
    expect(digitosFueraDeIds(texto)).toEqual([]);
  });

  it("control positivo: un H05, un número o un dígito suelto sí los detecta, y H01 a H04 no", () => {
    expect(digitosFueraDeIds("{ref:H05}")).not.toEqual([]);
    expect(digitosFueraDeIds("hasta 4 frases")).toEqual(["4"]);
    expect(digitosFueraDeIds("H01 H02 H03 H04")).toEqual([]);
    expect(digitosFueraDeIds(`${texto} H05`)).not.toEqual([]);
  });

  it("el candado se ajustó solo a SIMULACION: DIARIO y ESCENARIOS siguen con H01 solo (REGLAS v5 usa H01 a H04 como SIMULACION)", () => {
    expect(digitosFueraDeIds(PROMPTS.REGLAS.texto)).toEqual([]);
    for (const tipo of ["DIARIO", "ESCENARIOS"] as const) expect(PROMPTS[tipo].texto.replace(/H01/g, ""), tipo).not.toMatch(/\p{N}/u);
  });
});

describe("prompt resumen-simulacion-v3 · los ejemplos JSON del texto pasan el validador", () => {
  /** Un paquete mínimo: H01 es el nombre de la especie y H02, el punto (el de la clave dada, con su sujeto si es de una especie). */
  function paqueteConPunto(idOrigen: string) {
    const entrada = entradaSimulacion();
    const nombre = entrada.hechos.find((h) => h.id === "H01");
    const punto = entrada.hechos.find((h) => h.id === idOrigen);
    if (nombre === undefined || punto === undefined) throw new Error("Falta un hecho ficticio.");
    return construirPaquete({ ...entrada, hechos: [nombre, { ...punto, id: "H02" }] });
  }
  const lineasDeEjemplo = (etiqueta: string): string => {
    const linea = texto.split("\n").find((l) => l.startsWith(`${etiqueta}: `));
    if (linea === undefined) throw new Error(`Falta el ejemplo «${etiqueta}».`);
    return linea.slice(etiqueta.length + 2);
  };
  const EJEMPLOS = { fraseEspecie: "Frase de una especie", fraseCartera: "Frase del portafolio", itemEspecie: "Ítem de una especie", itemCartera: "Ítem del portafolio" } as const;
  const segmentos = (etiqueta: string) => JSON.parse(lineasDeEjemplo(etiqueta)) as { segmentos: unknown[] };

  it("los cuatro ejemplos son JSON de segmentos y usan dos ids distintos en los de una especie (H01 el nombre, H02 el punto)", () => {
    for (const e of Object.values(EJEMPLOS)) expect(Array.isArray(segmentos(e).segmentos), e).toBe(true);
    for (const e of [EJEMPLOS.fraseEspecie, EJEMPLOS.itemEspecie]) {
      const refs = (segmentos(e).segmentos as { ref?: string }[]).flatMap((s) => (s.ref === undefined ? [] : [s.ref]));
      expect(refs, e).toEqual(["H01", "H02"]);
    }
    for (const e of [EJEMPLOS.fraseCartera, EJEMPLOS.itemCartera]) {
      expect((segmentos(e).segmentos as { ref?: string }[]).flatMap((s) => (s.ref === undefined ? [] : [s.ref])), e).toEqual(["H02"]);
    }
  });

  it("una especie: la frase y el ítem se publican con el nombre puesto por el código", () => {
    const paquete = paqueteConPunto("H02");
    const salida = JSON.stringify({ frases: [segmentos(EJEMPLOS.fraseEspecie)], revisar: [segmentos(EJEMPLOS.itemEspecie)] });
    const r = validarSalida(salida, paquete);
    expect(r.ok, JSON.stringify(r)).toBe(true);
    if (r.ok) {
      expect(r.resumen.frases[0]?.texto).toBe("El peso de la especie FICTICIA-ALFA queda en 42,5 %, muy elevado.");
      expect(r.resumen.revisar[0]?.texto).toBe("Peso de la especie FICTICIA-ALFA en 42,5 %");
    }
  });

  it("el portafolio: la frase y el ítem se publican sin nombre", () => {
    const paquete = paqueteConPunto("H03");
    const salida = JSON.stringify({ frases: [segmentos(EJEMPLOS.fraseCartera)], revisar: [segmentos(EJEMPLOS.itemCartera)] });
    const r = validarSalida(salida, paquete);
    expect(r.ok, JSON.stringify(r)).toBe(true);
  });

  it("el JSON de la respuesta que pide el texto (frases y revisar) tiene la forma de salida-v3", () => {
    const m = /Responda solo con un JSON de esta forma: (\{"frases".*?\}\]\})\./u.exec(texto);
    expect(m, "falta la forma de la respuesta").not.toBeNull();
    const salida = JSON.parse(m?.[1] ?? "null") as { frases: unknown[]; revisar: unknown[] };
    expect(salida.frases.length).toBeGreaterThan(0);
    expect(salida.revisar.length).toBeGreaterThan(0);
    const r = validarSalida(JSON.stringify(salida), paqueteConPunto("H02"));
    expect(r.ok, JSON.stringify(r)).toBe(true);
  });

  it("el texto no trae ningún ejemplo incorrecto: ni «de la especie» dos veces ni el punto repetido dentro de un ejemplo", () => {
    for (const e of Object.values(EJEMPLOS)) {
      const linea = lineasDeEjemplo(e);
      expect(linea.split("de la especie").length - 1, e).toBeLessThanOrEqual(1);
      const refs = linea.match(/"ref":"H0[0-9]"/gu) ?? [];
      expect(new Set(refs).size, e).toBe(refs.length);
    }
  });
});

describe("prompt resumen-simulacion-v3 · el pedido", () => {
  it("armarPedido lo acepta con la vista ciega de un paquete de SIMULACION y el esquema v3, sin datos del paquete", () => {
    const paquete = construirPaquete(entradaSimulacion());
    const pedido = armarPedido({ paquete, prompt, esquemaSalida: ESQUEMA_SALIDA_V3, limiteMs: 60_000 });
    expect(pedido.prompt.hash).toBe(prompt.hash);
    expect(JSON.stringify(pedido.vista)).not.toMatch(/FICTICIA|42,5|rango": "TOCADA/u);
  });
});
