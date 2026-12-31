import { describe, expect, test } from "vitest";
import { filtrarPublicacion, type ContextoFiltro } from "@/lectura/filtrar";
import type { PublicacionX } from "@/x/esquema";
import { AHORA, AJUSTES, DIA, HORA, hace } from "./apoyo/ajustes";

const publicacion = (cambios: Partial<PublicacionX> = {}): PublicacionX => ({
  id: "100",
  autorId: "200",
  autor: null,
  conversacionId: "90",
  creadaEn: hace(HORA),
  tipo: "respuesta",
  respondeA: "95",
  texto: "@cuenta_ejemplo texto inventado",
  textoSinDestinatarios: "texto inventado",
  destinatarios: ["cuenta_ejemplo"],
  cifras: null,
  ...cambios,
});
const propia = (cambios: Partial<PublicacionX> = {}) => publicacion({ autorId: "7", ...cambios });
const contexto = (cambios: Partial<ContextoFiltro> = {}): ContextoFiltro => ({
  fuente: "menciones",
  cuentaId: "7",
  ahora: AHORA,
  primeraLecturaEn: null,
  ajustes: AJUSTES,
  ...cambios,
});
const enPropias = contexto({ fuente: "propias" });
const mas = (ms: number) => new Date(AHORA.getTime() + ms);

function guardada(p: PublicacionX, c = contexto()) {
  const f = filtrarPublicacion(p, c);
  if (!f.guardar) throw new Error(`se omitió: ${f.motivo}`);
  return f;
}

describe("menciones", () => {
  test("la fila lleva autor, texto original, vencimiento y los ids de la conversación", () => {
    expect(guardada(publicacion())).toEqual({
      guardar: true,
      fila: {
        xId: "100",
        origen: "mencion",
        autorXId: "200",
        tipo: "respuesta",
        conversacionXId: "90",
        respondeAXId: "95",
        creadaEn: hace(HORA),
        venceEn: mas(72 * HORA),
        texto: "@cuenta_ejemplo texto inventado",
      },
      terceros: null,
      huellaVenceEn: new Date(hace(HORA).getTime() + 8 * DIA),
    });
  });

  test("releerla no alarga el plazo: cuenta desde la primera lectura", () => {
    const f = guardada(publicacion(), contexto({ primeraLecturaEn: hace(48 * HORA) }));
    expect(f.fila.venceEn).toEqual(mas(24 * HORA));
  });

  test.each<[string, PublicacionX, string]>([
    ["de la propia cuenta", propia(), "mencion_propia"],
    ["anterior a la ventana", publicacion({ creadaEn: hace(7 * DIA + 1) }), "fuera_de_ventana"],
  ])("se omite la %s", (_caso, p, motivo) => {
    expect(filtrarPublicacion(p, contexto())).toEqual({ guardar: false, motivo });
  });

  test("una republicación ajena conserva el texto: igual vence", () => {
    expect(guardada(publicacion({ tipo: "republicacion", respondeA: null })).fila.texto).not.toBeNull();
  });
});

describe("propias", () => {
  test("al leerla no se deja huella", () => {
    expect(guardada(propia(), enPropias)).toHaveProperty("huellaVenceEn", null);
  });

  test("no vence, no lleva autor y no se corta por la ventana", () => {
    const p = propia({ tipo: "original", respondeA: null, conversacionId: "100", creadaEn: hace(400 * DIA) });
    const f = guardada(p, enPropias);
    expect(f.fila).toMatchObject({ origen: "propia", autorXId: null, venceEn: null, conversacionXId: "100" });
    expect(f.terceros).toBeNull();
  });

  test("una republicación no guarda texto", () => {
    const p = propia({ tipo: "republicacion", respondeA: null, conversacionId: "100", texto: "RT texto de otro" });
    expect(guardada(p, enPropias).fila.texto).toBeNull();
  });

  test("respuesta en conversación de otro: los ids de tercero van aparte, con 72 horas", () => {
    const f = guardada(propia(), enPropias);
    expect(f.fila).toMatchObject({ respondeAXId: null, conversacionXId: null });
    expect(f.terceros).toEqual({ xId: "100", respondeAXId: "95", conversacionXId: "90", venceEn: mas(72 * HORA) });
  });

  test("el plazo de los ids de tercero tampoco se alarga", () => {
    const c = contexto({ fuente: "propias", primeraLecturaEn: hace(48 * HORA) });
    expect(guardada(propia(), c).terceros?.venceEn).toEqual(mas(24 * HORA));
  });

  test("respuesta dentro de su propia conversación: la conversación va en la fila; a quién responde, aparte", () => {
    const f = guardada(propia({ conversacionId: "100" }), enPropias);
    expect(f.fila).toMatchObject({ conversacionXId: "100", respondeAXId: null });
    expect(f.terceros).toMatchObject({ respondeAXId: "95", conversacionXId: null });
  });

  test("conversación que no se puede atribuir: se trata como de tercero", () => {
    const f = guardada(propia({ tipo: "cita", respondeA: null }), enPropias);
    expect(f.fila.conversacionXId).toBeNull();
    expect(f.terceros).toMatchObject({ respondeAXId: null, conversacionXId: "90" });
  });

  test("sin conversación ni respuesta no hay registro aparte", () => {
    expect(guardada(propia({ respondeA: null, conversacionId: null }), enPropias).terceros).toBeNull();
  });

  test("una de otro autor entre las propias no se guarda como propia", () => {
    expect(filtrarPublicacion(publicacion(), enPropias)).toEqual({ guardar: false, motivo: "autor_ajeno" });
  });
});
