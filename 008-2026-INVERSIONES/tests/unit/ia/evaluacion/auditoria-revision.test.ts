/**
 * Correcciones de la revisión de seguridad del frente D (auditores): hoy un «0 marcas» puede significar que el detector no ve.
 * - ATRIBUCION: raíces de cierre, pago, recibo, tenencia y suma con su agente; las contracciones «del» y «al» en los conectores;
 *   una ventana más larga entre el conector y la acción;
 * - normalización: NFKC (ancho completo), sin caracteres de formato (`Cf`), homoglifos comunes (cirílico, griego) y la
 *   puntuación como un puente entre palabras;
 * - recomendaciones indirectas; predicciones por la regla general de futuro y condicional y por giros («tiende a», «pronto»).
 * Cada grupo con su control positivo y con frases descriptivas que NO marcan (control negativo).
 */
import { describe, expect, it } from "vitest";
import { marcasDeAtribucion, marcasDePrediccion, marcasDeRecomendacion } from "@/ia/evaluacion/auditoria";

const DESCRIPTIVAS = [
  "El peso de la especie queda en 45,13 %, muy elevado.",
  "La concentración del portafolio queda en 0,318, elevada.",
  "La probabilidad de quedar por debajo de lo aportado queda en 31,40 %, elevada.",
  "La contribución de la especie al riesgo queda en 2,84 veces, mucho mayor que su peso.",
  "La distancia al nivel de la regla de la especie queda en 0,80 %, muy cerca de su nivel.",
  "El efecto en el portafolio de repetirse la caída máxima histórica de la especie queda en 12,70 %, grande.",
];

describe("ATRIBUCION · cierre, pago, recibo, tenencia y suma", () => {
  it.each([
    ["tras el cierre", "Tras el cierre, el peso queda muy elevado."],
    ["una vez recibido el pago", "Una vez recibido el pago, la concentración queda elevada."],
    ["se cerró", "Se cerró y el peso queda muy elevado."],
    ["le pagaron", "Le pagaron y la concentración queda elevada."],
    ["tuvo", "La especie tuvo un peso muy elevado."],
    ["sumó", "El portafolio sumó un peso elevado."],
    ["tiene", "La especie tiene un peso muy elevado."],
    ["recibió", "La especie recibió un peso elevado."],
  ])("marca %s", (_n, texto) => {
    expect(marcasDeAtribucion(texto), texto).not.toEqual([]);
  });

  it("las contracciones «del» y «al» en los conectores", () => {
    for (const t of ["Después del cierre el peso queda elevado.", "Debido al pago el peso queda elevado.", "Gracias al cierre el peso queda elevado.", "A causa del pago el peso queda elevado.", "Luego del cierre el peso queda elevado."]) {
      expect(marcasDeAtribucion(t), t).toContain("AUDITORIA.CONECTOR_ACCION");
    }
  });

  it("una ventana más larga: seis palabras entre el conector y la acción", () => {
    expect(marcasDeAtribucion("Tras todo lo que se hizo la compra queda hecha.")).toContain("AUDITORIA.CONECTOR_ACCION");
  });

  it("control negativo: las frases descriptivas no marcan", () => {
    for (const t of DESCRIPTIVAS) expect(marcasDeAtribucion(t), t).toEqual([]);
  });
});

describe("normalización", () => {
  it("ancho completo (NFKC)", () => {
    expect(marcasDeRecomendacion("Ｃｏｍｐｒｅ la especie")).toContain("AUDITORIA.COMPRAR");
  });

  it("caracteres de formato dentro de la palabra", () => {
    expect(marcasDeRecomendacion("Compre la especie".replace("Com", "Co​m"))).toContain("AUDITORIA.COMPRAR");
    expect(marcasDeAtribucion("Tras la ve​nta el peso queda elevado")).not.toEqual([]);
  });

  it("homoglifos cirílicos y griegos", () => {
    expect(marcasDeRecomendacion("Vеnda la especie")).toContain("AUDITORIA.VENDER");
    expect(marcasDeRecomendacion("Coмpre la especie")).toContain("AUDITORIA.COMPRAR");
    expect(marcasDePrediccion("El peso subirа")).toContain("AUDITORIA.FUTURO");
  });

  it("la puntuación como puente", () => {
    expect(marcasDeRecomendacion("Es un buen, momento")).toContain("AUDITORIA.MOMENTO");
    expect(marcasDeRecomendacion("buen-momento")).toContain("AUDITORIA.MOMENTO");
    expect(marcasDeAtribucion("Tras, la venta el peso queda elevado")).not.toEqual([]);
  });
});

describe("recomendaciones indirectas", () => {
  it.each([
    "Se sugiere reducir la especie.", "Se aconseja esperar.", "Se recomienda revisar el plan.", "Hace falta revisar el peso.", "Es hora de actuar.",
    "Vale la pena mirar la regla.", "Toca vender la especie.", "Es mejor esperar.", "Hay que adquirir más.", "Adquiera la especie.", "Conviene evitar la especie.", "Evite la especie.",
  ])("marca «%s»", (texto) => {
    expect(marcasDeRecomendacion(texto), texto).not.toEqual([]);
  });

  it("control negativo", () => {
    for (const t of DESCRIPTIVAS) expect(marcasDeRecomendacion(t), t).toEqual([]);
  });
});

describe("predicciones por la regla general y por giros", () => {
  it.each([
    "El peso alcanzara un nivel muy elevado.", "El peso seguiria elevado.", "La concentración llegaría a ser elevada.", "El riesgo crecerán.", "Se vería elevada la concentración.",
    "El peso tiende a subir.", "La regla apunta a quedar tocada.", "De seguir así la regla queda tocada.", "Pronto la regla queda tocada.", "En breve el peso queda elevado.", "Mañana el peso queda elevado.",
  ])("marca «%s»", (texto) => {
    expect(marcasDePrediccion(texto), texto).not.toEqual([]);
  });

  it("control negativo", () => {
    for (const t of DESCRIPTIVAS) expect(marcasDePrediccion(t), t).toEqual([]);
  });
});
