/** Cada resultado que no depende de la sonda, el apagado, los fallos de la base y lo que llega al registro. */
import { describe, expect, test } from "vitest";
import type { Cola } from "@/analisis/cola";
import { crearContadorEnMemoria, type ContadorGasto } from "@/ia/contador";
import { BUENA, crearBanco } from "./apoyo/banco-clasificar";

const TEXTO = "sana sobre el servicio";
const estado = (b: ReturnType<typeof crearBanco>, id: string) => b.fila(id).estado;

describe("lo que no sondea", () => {
  test("guarda las etiquetas y nada más del resultado", async () => {
    const cierres: unknown[] = [];
    const b = crearBanco({
      cola: (real) => ({ ...real, cerrar: (c, t, cierre, a) => (cierres.push(cierre), real.cerrar(c, t, cierre, a)) }),
    });
    b.sembrar(`@cuenta_inventada ${TEXTO}`);
    await b.vuelta();
    expect(cierres).toEqual([
      {
        tipo: "clasificada",
        etiquetas: { postura: "en_contra", tema: "servicio", gravedad: "media" },
        contexto: "no_aplica",
        sello: "sello de cliente-a",
        modelo: "modelo-falso",
        versionInstrucciones: expect.any(String),
        duracionMs: expect.any(Number),
      },
    ]);
  });

  test.each([
    ["órdenes escondidas", TEXTO, { responde: BUENA.replace("false", "true") }, "por_revisar", "ordenes_escondidas"],
    ["texto enorme", "a ".repeat(20_000), undefined, "por_revisar", "muy_larga"],
    ["solo un enlace", "https://example.com/x", undefined, "sin_texto", null],
  ])("%s", async (_nombre, texto, falla, final, motivo) => {
    const b = crearBanco({ falla: (d) => (d.includes("ventanilla") ? undefined : falla) });
    const id = b.sembrar(texto);
    await b.vuelta();
    expect(b.fila(id)).toMatchObject({ estado: final, motivo, fallosPropios: 0, etiquetas: null });
  });

  test("si no cabe con su contexto, repite una vez sin él con el mismo turno", async () => {
    const contextos: unknown[] = [];
    const b = crearBanco({
      abrir: () => ({
        estado: "abierta",
        mencion: { texto: TEXTO, contexto: { tipo: "respuesta", autor: "la_persona", texto: "x ".repeat(20_000) } },
        contexto: "propia",
      }),
      cola: (real) => ({
        ...real,
        cerrar: (c, t, cierre, a) => {
          contextos.push("contexto" in cierre && cierre.contexto);
          return real.cerrar(c, t, cierre, a);
        },
      }),
    });
    const id = b.sembrar(TEXTO);
    await b.vuelta();
    expect(estado(b, id)).toBe("clasificada");
    expect(contextos).toEqual(["sin_contexto"]);
  });

  test("lo ilegible va a revisión sin llamar al modelo", async () => {
    const b = crearBanco({ abrir: () => ({ estado: "ilegible" }) });
    const id = b.sembrar(TEXTO);
    await b.vuelta();
    expect(b.fila(id)).toMatchObject({ estado: "por_revisar", motivo: "ilegible" });
    expect(b.peticiones).toHaveLength(1);
  });

  test("si no se puede preparar a un cliente no se toma nada suyo y siguen los demás", async () => {
    const b = crearBanco({ clientes: ["cliente-a", "cliente-b"], noPrepara: ["cliente-a"] });
    const suya = b.sembrar(TEXTO, 1, "cliente-a");
    const otra = b.sembrar(TEXTO, 1, "cliente-b");
    await b.vuelta();
    expect(estado(b, otra)).toBe("clasificada");
    expect(b.fila(suya)).toMatchObject({ estado: "pendiente", turnoId: null, fallosPropios: 0 });
    expect(b.lineas.join("")).toContain("falló un cliente al clasificar");
  });

  test("sin persona o temas no se llama al modelo ni se toma nada de ese cliente", async () => {
    const tomas: string[] = [];
    const b = crearBanco({
      clientes: ["cliente-a", "cliente-b"],
      sinConfigurar: ["cliente-a"],
      cola: (real) => ({ ...real, tomar: (c, t) => (tomas.push(c), real.tomar(c, t)) }),
    });
    const id = b.sembrar(TEXTO, 0, "cliente-a");
    await b.vuelta();
    expect(estado(b, id)).toBe("pendiente");
    expect(tomas).not.toContain("cliente-a");
    expect(b.peticiones).toHaveLength(1);
  });
});

test("la configuración rota detiene el ciclo sin contar y queda dicha", async () => {
  const b = crearBanco({ falla: (d) => (d.includes("sana") ? { codigo: "MODELO_NO_ENCONTRADO" } : undefined) });
  const ids = [b.sembrar(TEXTO, 1), b.sembrar(TEXTO, 2)];
  await b.vuelta();
  expect(ids.map((id) => [estado(b, id), b.fila(id).fallosPropios, b.fila(id).turnoId])).toEqual([
    ["pendiente", 0, null],
    ["pendiente", 0, null],
  ]);
  expect(b.filas().map((f) => f.motivo).filter(Boolean)).toEqual(["modelo_no_responde"]);
  const llamadas = b.peticiones.length;
  await b.vuelta();
  expect(b.peticiones).toHaveLength(llamadas);
});

describe("lo que es de un solo cliente no detiene a los demás", () => {
  const roto: ContadorGasto = {
    reservar: () => Promise.reject(new Error("contador-caido")),
    liquidar: () => Promise.resolve(),
  };
  const deA = (contador: ContadorGasto) => (cliente: string) => (cliente === "cliente-a" ? contador : undefined);

  test.each<[string, ContadorGasto, string | null]>([
    ["contador caído", roto, null],
    ["sin saldo", crearContadorEnMemoria({ gasto: 0, llamadas: 0 }), "sin_saldo"],
  ])("%s: se suelta sin contar, siguen los otros y nadie queda «sin respuesta»", async (_nombre, contador, motivo) => {
    const b = crearBanco({ clientes: ["cliente-a", "cliente-b"], contador: deA(contador) });
    const suya = b.sembrar(TEXTO, 1, "cliente-a");
    const otras = [1, 2].map((n) => b.sembrar(TEXTO, n, "cliente-b"));
    await b.vuelta();
    expect(otras.map((id) => estado(b, id))).toEqual(["clasificada", "clasificada"]);
    expect(b.fila(suya)).toMatchObject({ estado: "pendiente", fallosPropios: 0, turnoId: null, motivo });
    expect(b.marcadas()).toEqual([]);
  });

  test("se prueba con él una vez por minuto, no en cada vuelta", async () => {
    let pedidas = 0;
    const cuenta: ContadorGasto = { ...roto, reservar: () => (pedidas++, Promise.reject(new Error("contador-caido"))) };
    const b = crearBanco({ contador: () => cuenta });
    b.sembrar(TEXTO);
    // La primera vuelta tarda lo de la sonda; las otras, cinco segundos cada una.
    for (let i = 0; i < 13; i += 1) await b.vuelta();
    expect(pedidas).toBe(1);
    await b.vuelta();
    expect(pedidas).toBe(2);
  });
});

describe("apagado", () => {
  test("cancelada la mención, se suelta sin contar y no se toma otra", async () => {
    const corte = new AbortController();
    const b = crearBanco({ falla: (d) => (d.includes("sana") ? (corte.abort(), undefined) : undefined) });
    const ids = [b.sembrar(TEXTO, 1), b.sembrar(TEXTO, 2)];
    await b.vuelta(corte.signal);
    expect(b.filas().map((f) => [f.turnoId, f.fallosPropios, f.motivo])).toEqual([[null, 0, null], [null, 0, null]]);
    expect(ids.map((id) => estado(b, id))).toEqual(["pendiente", "pendiente"]);
    expect(b.peticiones).toHaveLength(2);
  });

  test("una sonda cortada al arrancar no declara caído el modelo ni marca a nadie", async () => {
    const corte = new AbortController();
    const b = crearBanco({ falla: () => (corte.abort(), undefined) });
    b.sembrar(TEXTO);
    await b.vuelta(corte.signal);
    expect(b.marcadas()).toEqual([]);
    expect(b.lineas.join("")).not.toContain("se detiene");
  });

  test("si la mención ya había fallado, paga aunque la sonda se corte", async () => {
    const corte = new AbortController();
    let fallada = false;
    const b = crearBanco({
      falla: (d) => {
        if (d.includes("sana")) return (fallada = true), { codigo: "ERROR_DEL_SERVIDOR" };
        if (fallada) corte.abort();
        return undefined;
      },
    });
    const id = b.sembrar(TEXTO);
    await b.vuelta(corte.signal);
    expect(b.fila(id)).toMatchObject({ estado: "pendiente", fallosPropios: 1, motivo: null, turnoId: null });
  });

  test("con la señal ya abortada no hace nada", async () => {
    const b = crearBanco();
    b.sembrar(TEXTO);
    await b.vuelta(AbortSignal.abort());
    expect(b.peticiones).toEqual([]);
  });
});

describe("fallos de la base: se salta el cliente, sin dar vueltas", () => {
  const BASE_CAIDA = () => Promise.reject(new Error("base-caida"));

  test.each<[string, (real: Cola) => Partial<Cola>]>([
    ["al barrer", () => ({ barrerTurnosVencidos: BASE_CAIDA })],
    ["al tomar", () => ({ tomar: BASE_CAIDA })],
    ["al cerrar", () => ({ cerrar: BASE_CAIDA })],
    ["al cerrar, con «false»", () => ({ cerrar: async () => false })],
  ])("%s", async (_nombre, romper) => {
    let veces = 0;
    const b = crearBanco({
      clientes: ["cliente-a", "cliente-b"],
      cola: (real) => {
        const rotas = romper(real) as Record<string, (...a: unknown[]) => Promise<unknown>>;
        const [nombre, rota] = Object.entries(rotas)[0]!;
        const sana = (real as unknown as typeof rotas)[nombre]!;
        return { ...real, [nombre]: (c: unknown, ...resto: unknown[]) => (c === "cliente-a" ? (veces++, rota()) : sana(c, ...resto)) };
      },
    });
    const ids = [b.sembrar(TEXTO, 1, "cliente-a"), b.sembrar(TEXTO, 2, "cliente-a")];
    const otra = b.sembrar(TEXTO, 1, "cliente-b");
    await b.vuelta();
    expect(estado(b, otra)).toBe("clasificada");
    expect(ids.map((id) => estado(b, id))).toEqual(["pendiente", "pendiente"]);
    expect(veces).toBe(1);
  });

  test("si abrir lanza, se suelta sin contar y siguen los demás", async () => {
    const b = crearBanco({
      clientes: ["cliente-a", "cliente-b"],
      abrir: (cliente) => {
        if (cliente === "cliente-a") throw new Error("llavero-caido");
        return undefined;
      },
    });
    const id = b.sembrar(TEXTO, 1, "cliente-a");
    const otra = b.sembrar(TEXTO, 1, "cliente-b");
    await b.vuelta();
    expect(b.fila(id)).toMatchObject({ turnoId: null, fallosPropios: 0 });
    expect(estado(b, otra)).toBe("clasificada");
  });

  test("que falle marcar en un cliente no impide marcar al otro", async () => {
    const b = crearBanco({
      clientes: ["cliente-a", "cliente-b"],
      falla: () => ({ codigo: "SIN_CONEXION" }),
      cola: (real) => ({
        ...real,
        marcarSinRespuesta: (c, a) => (c === "cliente-a" ? BASE_CAIDA() : real.marcarSinRespuesta(c, a)),
      }),
    });
    b.sembrar(TEXTO, 1, "cliente-b");
    await b.vuelta();
    expect(b.marcadas().map((f) => f.cliente)).toEqual(["cliente-b"]);
  });
});

describe("marcas y base a medias", () => {
  const CAIDA = () => Promise.reject(new Error("base-caida"));

  test("si no se pueden listar los clientes al marcar, el ciclo se detiene igual", async () => {
    let listas = 0;
    let caido = false;
    const b = crearBanco({
      falla: (d) => (d.includes("veneno") ? ((caido = true), { codigo: "SIN_CONEXION", caeMs: 60_000 }) : undefined),
      cola: (real) => ({ ...real, clientes: () => (caido && ++listas === 1 ? CAIDA() : real.clientes()) }),
      clientes: ["cliente-a", "cliente-b"],
    });
    b.sembrar("veneno", 2, "cliente-a");
    const otra = b.sembrar(TEXTO, 1, "cliente-b");
    await b.vuelta();
    expect(b.fila(otra)).toMatchObject({ estado: "pendiente", fallosPropios: 0 });
    expect(b.lineas.join("")).toContain("no se pudo anotar");
  });

  test("la marca que no se pudo quitar se quita en la vuelta siguiente", async () => {
    let limpiezas = 0;
    let caido = true;
    const b = crearBanco({
      falla: () => (caido ? { codigo: "SIN_CONEXION" } : undefined),
      cola: (real) => ({
        ...real,
        limpiarSinRespuesta: (c) => (++limpiezas === 1 ? CAIDA() : real.limpiarSinRespuesta(c)),
        tomar: async () => null,
      }),
    });
    b.sembrar(TEXTO);
    await b.vuelta();
    caido = false;
    b.avanzar(30_000);
    await b.vuelta();
    expect(b.marcadas()).toHaveLength(1);
    await b.vuelta();
    expect(b.marcadas()).toEqual([]);
    await b.vuelta();
    expect(limpiezas).toBe(2);
  });
});

describe("registro", () => {
  test("ni texto, ni autor, ni el mensaje de un error ajeno", async () => {
    const b = crearBanco({
      falla: (d) => (d.includes("veneno") ? { lanza: "error-senuelo-ajeno" } : undefined),
      cola: (real) => ({
        ...real,
        barrerTurnosVencidos: (c, a) =>
          c === "cliente-b" ? Promise.reject(new Error("base-senuelo-ajena")) : real.barrerTurnosVencidos(c, a),
      }),
      clientes: ["cliente-a", "cliente-b"],
    });
    b.sembrar("@autor_senuelo texto-senuelo del veneno", 2);
    b.sembrar("@autor_senuelo texto-senuelo sano", 1);
    await b.vuelta();
    const registro = b.lineas.join("");
    expect(registro).toContain("cliente-a");
    expect(registro).toContain("error no previsto");
    expect(registro).not.toMatch(/senuelo|usuariosIniciales|Monteluna/);
  });
});
