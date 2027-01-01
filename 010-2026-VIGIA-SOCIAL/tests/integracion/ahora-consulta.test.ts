/** Lo que lee «Ahora» contra la base real, con el rol de la web. Los conteos se comparan con la versión lenta y obvia. */
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { cargar, type OpcionesAhora } from "@/ahora/cargar";
import { leerAhora } from "@/ahora/leer-ahora";
import { responderSugerida } from "@/ahora/responder";
import type { Resumen } from "@/ahora/resumen";
import { cuentaConectada } from "@/conexion-x/cuenta-conectada";
import { conClienteDeAgente, type Transaccion } from "@/db/con-cliente";
import { AGUA, PUENTE } from "../unit/ahora/apoyo";
import { resumenDe, type Mencion } from "../unit/ahora/apoyo-menciones";
import { AHORA, conectarX, dejarListo, ENTORNO, hace, ponerFuente, ponerJson, ponerRecorrido, sembrarCortada, sembrarMencion } from "./apoyo/ahora";
import { conectar } from "./apoyo/conexiones";
import { CLIENTE_A, CLIENTE_B, sembrarClientes, USUARIO } from "./apoyo/gasto";
import { vaciarBase } from "./apoyo/limpieza";
import { conCliente } from "./apoyo/web";

let arranque: PrismaClient;
let app: PrismaClient;
let agente: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  app = conectar("APP", 1);
  agente = conectar("AGENTE", 1);
});
beforeEach(async () => {
  await sembrarClientes(arranque);
  await dejarListo(arranque, CLIENTE_A);
});
afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque?.$disconnect(), app?.$disconnect(), agente?.$disconnect()]);
});

const OPCIONES: OpcionesAhora = { ahora: AHORA, entorno: ENTORNO };
const comoWeb = <T>(fn: (tx: Transaccion) => Promise<T>, cliente = CLIENTE_A) => conCliente(cliente, USUARIO, fn, app);
const cargado = (o: Partial<OpcionesAhora> = {}, cliente = CLIENTE_A) =>
  comoWeb((tx) => cargar(tx, { ...OPCIONES, ...o }), cliente);
const mencion = (minutos: number, cambios: Partial<Mencion> = {}): Mencion => ({
  en: hace(minutos), autor: "1", estado: "clasificada", enContra: true, tema: AGUA, alta: false, ...cambios,
});
const sembrar = async (menciones: readonly (Mencion & { sinCola?: boolean })[], cliente = CLIENTE_A) => {
  for (const m of menciones) await sembrarMencion(arranque, cliente, m);
};
const desconectarX = () => arranque.$executeRaw`DELETE FROM x_autorizacion`;
const quitarFuente = () => arranque.$executeRaw`DELETE FROM lectura_fuente`;

/** Mulberry32. */
function azar(semilla: number): () => number {
  let a = semilla;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function inventar(semilla: number, cuantas: number): (Mencion & { sinCola: boolean })[] {
  const al = azar(semilla);
  const estados = ["clasificada", "clasificada", "clasificada", "pendiente", "por_revisar", "sin_texto"] as const;
  return Array.from({ length: cuantas }, (_, i) => {
    const estado = estados[Math.floor(al() * estados.length)]!;
    return {
      // Un milisegundo distinto para cada una: sin empates de hora.
      en: new Date(hace(Math.floor(al() ** 2 * 26 * 60)).getTime() - i),
      autor: String(100 + Math.floor(al() * 20)),
      estado,
      enContra: al() < 0.5,
      tema: al() < 0.6 ? AGUA : PUENTE,
      alta: al() < 0.1,
      sinCola: estado === "pendiente" && al() < 0.5,
    };
  });
}

/** La versión lenta pone los temas en cero; la base no los trae. */
const comparable = (r: Resumen): Resumen => ({
  ...r,
  ventana: {
    ...r.ventana,
    temas: r.ventana.temas.filter((t) => t.autores > 0).toSorted((a, b) => a.nombre.localeCompare(b.nombre)),
  },
});
const soloDelContrato = (r: Resumen): Resumen => {
  const { autoresEnContraOPendientes } = r.anterior;
  const { menciones, analizadas, enContra, sinAnalizar, porRevisar, completo } = r.hoy;
  return { ...r, anterior: { autoresEnContraOPendientes }, hoy: { menciones, analizadas, enContra, sinAnalizar, porRevisar, completo } };
};

describe("los conteos", () => {
  test.each([
    [1, 0], [2, 1], [3, 25], [4, 60], [5, 60], [6, 120],
  ])("con la semilla %i y %i menciones, son los de la versión lenta", async (semilla, cuantas) => {
    const menciones = inventar(semilla, cuantas);
    await sembrar(menciones);
    await sembrar(inventar(semilla + 100, 20), CLIENTE_B);
    const { resumen } = await cargado();
    expect(comparable(resumen)).toEqual(comparable(soloDelContrato(resumenDe(menciones, AHORA, { ultima: hace(1) }))));
  });

  test("los bordes: la que cumple justo una hora ya no está en la ventana, y la de la medianoche es de hoy", async () => {
    const medianoche = new Date("2030-01-15T05:00:00.000Z");
    const menciones = [
      mencion(60), mencion(0, { autor: "2" }), mencion(120, { autor: "3" }),
      { ...mencion(0, { autor: "4" }), en: medianoche },
      { ...mencion(0, { autor: "5" }), en: new Date(medianoche.getTime() - 1) },
      { ...mencion(0, { autor: "6" }), en: new Date(hace(60).getTime() + 1) },
    ];
    await sembrar(menciones);
    const { resumen } = await cargado();
    expect(resumen.ventana.menciones).toBe(2);
    expect(resumen.hoy.menciones).toBe(5);
    expect(comparable(resumen)).toEqual(comparable(soloDelContrato(resumenDe(menciones, AHORA, { ultima: hace(1) }))));
  });

  test("lo propio y lo de otro cliente no cuentan", async () => {
    await sembrar([mencion(5)], CLIENTE_B);
    await arranque.$executeRaw`
      INSERT INTO publicacion (id, cliente_id, x_id, origen, tipo, creada_en, texto_sobre, llave_version)
      VALUES (gen_random_uuid(), ${CLIENTE_A}::text::uuid, '999', 'propia', 'original',
        ${hace(3).toISOString()}::text::timestamptz, '{}'::jsonb, 1)`;
    const { resumen } = await cargado();
    expect([resumen.hoy.menciones, resumen.pendientes.sinAnalizar]).toEqual([0, 0]);
  });

  test("un tema que ya no está en la lista cuenta como «otro», sin contar dos veces la cuenta", async () => {
    await sembrar([mencion(5, { tema: "los parques", alta: true }), mencion(6, { tema: "las vías" })]);
    const { resumen } = await cargado();
    expect(resumen.ventana.temas).toEqual([{ nombre: "otro", autores: 1 }]);
    expect(resumen.gravedadAlta.recientes).toEqual([{ en: hace(5), tema: null }]);
    expect(resumen.temas.map((t) => t.enContra)).toEqual([0, 0]);
  });
});

describe("lo que ya no se puede saber", () => {
  test("sin la publicación no se sabe de qué cuenta era: ni unión, ni cuentas por tema", async () => {
    await sembrar([mencion(5), mencion(7, { autor: "2" })]);
    await sembrarCortada(arranque, CLIENTE_A, new Date("2030-01-15T20:00:00Z"), { gravedad: "alta" });
    const { resumen } = await cargado();
    expect(resumen.ventana).toMatchObject({ menciones: 3, enContra: 3, autoresEnContra: 2, autoresEnContraOPendientes: null });
    expect(resumen.temas[0]).toMatchObject({ enContra: 3, autores: null });
    expect(resumen.gravedadAlta).toEqual({ total: 1, deAyer: 0, recientes: [] });
  });

  test("si las graves más nuevas perdieron la hora, no se da por «última» una anterior", async () => {
    await sembrar([90, 91, 92].map((m) => mencion(m, { alta: true })));
    // Entre las 18:00 y las 19:00: pudo ser más nueva que cualquiera de las tres.
    await sembrarCortada(arranque, CLIENTE_A, new Date("2030-01-15T18:00:00Z"), { gravedad: "alta" });
    const { total, recientes } = (await cargado()).resumen.gravedadAlta;
    expect([total, recientes.map((x) => x.en)]).toEqual([4, [hace(90), hace(91)]]);
  });

  test("la cortada en la hora en que empieza la ventana podría ser de ella", async () => {
    await sembrarCortada(arranque, CLIENTE_A, new Date("2030-01-15T19:00:00Z"));
    const { resumen } = await cargado();
    expect(resumen.ventana).toMatchObject({ menciones: 0, autoresEnContraOPendientes: null });
  });

  test("una cortada que no era crítica no impide saberlo", async () => {
    await sembrarCortada(arranque, CLIENTE_A, new Date("2030-01-15T20:00:00Z"), { postura: "a_favor" });
    expect((await cargado()).resumen.ventana.autoresEnContraOPendientes).toBe(0);
  });

  test("si el texto se conserva menos que el periodo, tampoco", async () => {
    await ponerJson(arranque, CLIENTE_A, "retencion_texto_horas", 1);
    const { resumen } = await cargado();
    expect(resumen.ventana.autoresEnContraOPendientes).toBeNull();
    expect(resumen.temas[0]!.autores).toBeNull();
    expect(resumen.tramos.at(-1)!.autoresEnContraOPendientes).toBe(0);
  });

  test.each([
    ["terminó dentro de la ventana", 59, 0],
    ["terminó justo al empezar la ventana", 60, 0],
    ["es más vieja que la ventana", 61, null],
  ])("la hora anterior solo está cubierta si la última lectura %s", async (_caso, minutos, esperado) => {
    await quitarFuente();
    await ponerFuente(arranque, CLIENTE_A, hace(minutos));
    expect((await cargado()).resumen.anterior.autoresEnContraOPendientes).toBe(esperado);
  });

  test("con un posible hueco y muchas menciones, ni la ventana ni la anterior se dan por completas", async () => {
    await quitarFuente();
    await ponerFuente(arranque, CLIENTE_A, hace(1), true);
    const varias = async (n: number, minutos: number) => {
      await arranque.$executeRaw`
        INSERT INTO publicacion (id, cliente_id, x_id, origen, autor_x_id, tipo, creada_en, leida_en, vence_en, texto_sobre, llave_version)
        SELECT gen_random_uuid(), ${CLIENTE_A}::text::uuid, (500000 + ${minutos}::int * 1000 + n)::text, 'mencion', '1', 'original',
          ${hace(minutos).toISOString()}::text::timestamptz, ${hace(minutos).toISOString()}::text::timestamptz,
          ${hace(minutos).toISOString()}::text::timestamptz + interval '72 hours', '{}'::jsonb, 1
        FROM generate_series(1, ${n}::int) n`;
    };
    const uniones = async () => {
      const { ventana, anterior } = (await cargado()).resumen;
      return [ventana.autoresEnContraOPendientes, anterior.autoresEnContraOPendientes];
    };
    await varias(399, 5);
    expect(await uniones()).toEqual([1, 0]);
    await varias(1, 90);
    expect(await uniones()).toEqual([1, null]);
    await varias(1, 6);
    expect(await uniones()).toEqual([null, null]);
    // Lo que no se entregó es más viejo que esas 400: las horas de antes tampoco son «calma», aunque tengan pocas o ninguna.
    const { tramos, temas } = (await cargado()).resumen;
    expect(new Set(tramos.map((t) => t.autoresEnContraOPendientes))).toEqual(new Set([null]));
    expect(temas.map((t) => t.autores)).toEqual([null, null]);
  });

  test("con un posible hueco, la hora con menos de 400 menciones desde que empezó sí se da por completa", async () => {
    await quitarFuente();
    await ponerFuente(arranque, CLIENTE_A, hace(1), true);
    await sembrar([mencion(5), mencion(90)]);
    const { tramos, temas } = (await cargado()).resumen;
    expect(tramos.every((t) => t.autoresEnContraOPendientes !== null)).toBe(true);
    expect(temas[0]!.autores).toBe(1);
  });

  test("tras saltarse una página, nada que empiece antes de ese momento se da por completo: ni calma ni «ninguna»", async () => {
    const saltada = async (minutos: number) => {
      await quitarFuente();
      await ponerFuente(arranque, CLIENTE_A, hace(1), true, hace(minutos));
      const { ventana, anterior, temas, tramos } = (await cargado()).resumen;
      return [ventana, anterior, tramos.at(-1)!, tramos[0]].map((c) => c.autoresEnContraOPendientes).concat(temas[0]!.autores);
    };
    expect(await saltada(2)).toEqual([null, null, null, null, null]);
    const carga = await comoWeb((tx) => leerAhora(tx, OPCIONES));
    expect(carga).toMatchObject({ datos: { mensaje: { nivel: null, texto: "Hoy no me consta ninguna mención." } } });
    // La ventana de ahora ya empezó después; la anterior y el día, no.
    expect(await saltada(61)).toEqual([0, null, 0, null, null]);
    expect(await saltada(121)).toEqual([0, 0, 0, null, null]);
    expect(await comoWeb((tx) => leerAhora(tx, OPCIONES))).toMatchObject({
      datos: { mensaje: { nivel: "calma", texto: "Va tranquilo: ninguna mención en la última hora." } },
    });
    const respuesta = await comoWeb((tx) => responderSugerida(tx, { ...OPCIONES, opcionId: "hora-pico" }));
    expect(JSON.stringify(respuesta)).toContain("Hoy no me consta ninguna mención.");
  });

  test("lo de hoy está completo solo si se leyó hoy y se conserva desde la medianoche", async () => {
    const completo = async (o: Partial<OpcionesAhora> = {}) => (await cargado(o)).resumen.hoy.completo;
    expect(await completo()).toBe(true);
    expect(await completo({ entorno: { VIGIA_RETENCION_TEXTO_HORAS: "15" } })).toBe(false);
    await quitarFuente();
    await ponerFuente(arranque, CLIENTE_A, new Date("2030-01-15T04:59:00Z"));
    expect(await completo()).toBe(false);
  });

  describe("lo guardado después de la última lectura terminada", () => {
    const parcial = async () => (await cargado()).resumen.parcialEn;
    const criticas = (cuantas: number, minutos = 10, guardada?: Date, cliente = CLIENTE_A) =>
      sembrar(Array.from({ length: cuantas }, (_, i) => mencion(minutos + i, { autor: String(i + 1), guardada })), cliente);
    const nivel = async (o: Partial<OpcionesAhora> = {}) => {
      const carga = await comoWeb((tx) => leerAhora(tx, { ...OPCIONES, ...o }));
      return carga.tipo === "datos" ? carga.datos.mensaje.nivel : carga.tipo;
    };
    const TRES_HORAS = { entorno: { ...ENTORNO, VIGIA_ALERTA_VENTANA_MIN: "180" } };
    const alasDe75 = async () => {
      await quitarFuente();
      await ponerFuente(arranque, CLIENTE_A, hace(75));
    };

    test("COMPUERTA: con críticas de sobra, el agente que vuelve de una caída y aún se pone al día no apaga la alerta", async () => {
      await alasDe75();
      expect(await nivel()).toBeNull();
      await ponerRecorrido(arranque, CLIENTE_A, hace(2), 40);
      await criticas(40, 5, hace(1));
      expect(await nivel()).toBe("alerta");
    });

    test("la sostiene por la hora en que se guardó", async () => {
      await quitarFuente();
      await ponerFuente(arranque, CLIENTE_A, hace(170));
      await criticas(12, 100, hace(61));
      expect(await nivel(TRES_HORAS)).toBeNull();
      await criticas(1, 120, hace(60));
      expect(await nivel(TRES_HORAS)).toBe("alerta");
    });

    test("no la revive una vieja recién guardada, ni la de otro cliente", async () => {
      await alasDe75();
      await criticas(12, 76, hace(1));
      await criticas(12, 5, hace(1), CLIENTE_B);
      expect(await parcial()).toBeNull();
      expect([await nivel(), await nivel(TRES_HORAS)]).toEqual([null, null]);
    });

    test("tras una caída, la frase dice primero la alerta y no la fecha con la anterior", async () => {
      await alasDe75();
      await criticas(12);
      expect(await parcial()).toEqual(hace(10));
      expect(await comoWeb((tx) => leerAhora(tx, OPCIONES))).toMatchObject({
        datos: {
          lectura: { tipo: "atrasada", ultima: { etiqueta: "14:06" } },
          mensaje: {
            nivel: "alerta",
            texto:
              "Al menos 12 cuentas en contra en la última hora, la mayoría por el corte de agua. " +
              "Desde las 14:06 tengo solo una parte.",
          },
        },
      });
    });

    test("cuenta aunque no haya entrado a la cola, y no lo que ya estaba", async () => {
      await alasDe75();
      await sembrar([mencion(80), mencion(75)]);
      expect(await parcial()).toBeNull();
      await sembrar([{ ...mencion(20, { estado: "pendiente" }), sinCola: true }]);
      expect(await parcial()).toEqual(hace(20));
      expect((await cargado()).resumen.hoy.completo).toBe(false);
    });

    test("lo propio no cuenta: se lee aparte", async () => {
      await alasDe75();
      await arranque.$executeRaw`
        INSERT INTO publicacion (id, cliente_id, x_id, origen, tipo, creada_en, texto_sobre, llave_version)
        VALUES (gen_random_uuid(), ${CLIENTE_A}::text::uuid, '998', 'propia', 'original',
          ${hace(3).toISOString()}::text::timestamptz, '{}'::jsonb, 1)`;
      expect(await parcial()).toBeNull();
    });

    test("sin ninguna lectura terminada no hay con qué comparar", async () => {
      await quitarFuente();
      await ponerFuente(arranque, CLIENTE_A, null);
      await criticas(1);
      expect(await parcial()).toBeNull();
    });
  });
});

describe("si está configurado", () => {
  const configurado = async (o: Partial<OpcionesAhora> = {}) => (await cargado(o)).resumen.configurado;

  test("con temas y con los nombres de la cuenta conectada", async () => {
    expect(await configurado()).toBe(true);
    await conectarX(arranque, CLIENTE_A, "701");
    expect(await configurado()).toBe(false);
    await desconectarX();
    expect(await configurado()).toBe(true);
  });

  test("sin los nombres, o sin temas, no", async () => {
    await arranque.$executeRaw`DELETE FROM persona_vigilada`;
    expect(await configurado()).toBe(false);
    expect((await cargado({}, CLIENTE_B)).resumen.configurado).toBe(false);
  });
});

describe("la cuenta de X conectada", () => {
  test("la ven igual la web y el agente, con la tarifa de la dueña solo si consta para esa cuenta", async () => {
    const lasDos = async () => [await comoWeb(cuentaConectada), await conClienteDeAgente(CLIENTE_A, cuentaConectada, agente)];
    const cuenta = { xId: "700", usuario: "inventada", esDuena: true };
    expect(await lasDos()).toEqual([cuenta, cuenta]);
    await conectarX(arranque, CLIENTE_A, "700", false);
    expect(await lasDos()).toEqual([{ ...cuenta, esDuena: false }, { ...cuenta, esDuena: false }]);
    // La dueña que consta es otra cuenta.
    await conectarX(arranque, CLIENTE_A, "700", true, "701");
    expect((await lasDos()).map((c) => c?.esDuena)).toEqual([false, false]);
    await desconectarX();
    expect(await lasDos()).toEqual([null, null]);
  });
});

describe("lo pendiente", () => {
  const pendientes = async () => (await cargado()).pendientes;
  const PENDIENTE = { estado: "pendiente" as const, enContra: false };

  test("sin nada pendiente", async () => {
    expect(await pendientes()).toEqual({ sinAnalizar: null, porRevisar: 0, vencidas: 0 });
  });

  test("lo que no ha entrado a la cola cuenta, y la más vieja puede ser de otro día", async () => {
    await sembrar([mencion(5, PENDIENTE), { ...mencion(48 * 60, PENDIENTE), sinCola: true }, mencion(9, { estado: "por_revisar" })]);
    expect(await pendientes()).toEqual({
      sinAnalizar: { cantidad: 2, desde: { iso: hace(48 * 60).toISOString(), etiqueta: "13 de enero, 15:21" }, motivo: "en_cola" },
      porRevisar: 1,
      vencidas: 0,
    });
  });

  test("sin configurar, ese es el motivo", async () => {
    await arranque.$executeRaw`DELETE FROM persona_vigilada`;
    await sembrarMencion(arranque, CLIENTE_A, mencion(5, PENDIENTE), { motivo: "modelo_no_responde", ultimo_intento_en: hace(2).toISOString() });
    expect((await pendientes()).sinAnalizar?.motivo).toBe("falta_configurar");
  });

  test("el modelo no responde, hasta que vuelve a clasificar", async () => {
    await sembrarMencion(arranque, CLIENTE_A, mencion(5, PENDIENTE), { motivo: "modelo_no_responde", ultimo_intento_en: hace(4).toISOString() });
    expect((await pendientes()).sinAnalizar?.motivo).toBe("modelo_no_responde");
    await sembrarMencion(arranque, CLIENTE_A, mencion(20), { cerrada_en: hace(10).toISOString() });
    expect((await pendientes()).sinAnalizar?.motivo).toBe("modelo_no_responde");
    await sembrarMencion(arranque, CLIENTE_A, mencion(21), { cerrada_en: hace(3).toISOString() });
    expect((await pendientes()).sinAnalizar?.motivo).toBe("en_cola");
  });

  test("lo vencido tiene su índice: sin él se recorren todos los días de análisis", async () => {
    const [indice] = await arranque.$queryRaw<Array<{ indexdef: string }>>`
      SELECT indexdef FROM pg_indexes WHERE indexname = 'analisis_mencion_vencida_idx'`;
    expect(indice?.indexdef).toMatch(/\(cliente_id, cerrada_en\) WHERE \(estado = 'vencida'::text\)$/);
  });

  test("las vencidas, solo de las últimas 24 horas", async () => {
    const vencida = (cerrada: string) => sembrarCortada(arranque, CLIENTE_A, new Date("2030-01-12T00:00:00Z"), {
      estado: "vencida", postura: null, tema: null, gravedad: null, modelo: null, version_instrucciones: null, cerrada_en: cerrada,
    });
    await vencida("2030-01-15T10:00:00Z");
    // Pudo cerrarse entre las 20:00 y las 21:00, y son las 20:21.
    await vencida("2030-01-14T20:00:00Z");
    await vencida("2030-01-14T19:00:00Z");
    expect((await pendientes()).vencidas).toBe(2);
  });
});

describe("leerAhora", () => {
  const leer = (o: Partial<OpcionesAhora> = {}, cliente = CLIENTE_A) => comoWeb((tx) => leerAhora(tx, { ...OPCIONES, ...o }), cliente);

  test("la alerta, de punta a punta", async () => {
    await sembrar(Array.from({ length: 12 }, (_, i) => mencion(3 + i, { autor: String(i), tema: i < 7 ? AGUA : PUENTE })));
    const carga = await leer();
    expect(carga).toMatchObject({
      tipo: "datos",
      datos: {
        mensaje: {
          nivel: "alerta",
          texto: "Subieron las críticas: 12 cuentas en contra en la última hora, la mayoría por el corte de agua.",
          opciones: [{ id: "tema:corte-de-agua" }],
        },
        lectura: { tipo: "al_dia", ultima: { etiqueta: "15:20" } },
        pendientes: { sinAnalizar: null },
      },
    });
    expect(carga.tipo === "datos" && carga.datos.horas.at(-1)).toMatchObject({ etiqueta: "15:21", menciones: 12, nivel: "alerta" });
    // Ni una cuenta, ni un id, ni el sobre.
    expect(JSON.stringify(carga)).not.toMatch(/autor|publicacion|sobre|700/);
  });

  test("una tanda recién leída y sin entrar a la cola no pasa por calma", async () => {
    await sembrar(Array.from({ length: 10 }, (_, i) => ({ ...mencion(3, { autor: String(i), estado: "pendiente", enContra: false }), sinCola: true })));
    expect(await leer()).toMatchObject({
      datos: { mensaje: { nivel: null, texto: "Llegaron 10 menciones en la última hora y me faltan 10 por analizar." } },
    });
  });

  test("sin conectar, con lo que se alcanzó a leer", async () => {
    await sembrar([mencion(5)]);
    await desconectarX();
    expect(await leer()).toMatchObject({
      datos: { lectura: { tipo: "sin_conectar", ultima: { etiqueta: "15:20" } }, mensaje: { nivel: null, texto: "Hasta las 15:20 iba 1 mención hoy, 1 en contra." } },
    });
  });

  test("conectada solo mientras la autorización esté vigente: ni por confirmar ni ya pedida de retirar", async () => {
    const conEstado = async (cambio: string) => {
      await conectarX(arranque, CLIENTE_A);
      await arranque.$transaction([
        arranque.$executeRawUnsafe("SET LOCAL session_replication_role = replica"),
        arranque.$executeRawUnsafe(`UPDATE x_autorizacion SET ${cambio}`),
      ]);
      const carga = await leer();
      return carga.tipo === "datos" ? carga.datos.lectura.tipo : carga.tipo;
    };
    expect(await conEstado("estado = 'vigente'")).toBe("al_dia");
    expect(await conEstado("estado = 'por_confirmar', vence_en = now() + interval '1 hour'")).toBe("sin_conectar");
    expect(await conEstado("estado = 'por_retirar', motivo = 'pedido', retiro_pedido_en = now()")).toBe("sin_conectar");
  });

  test("la conexión de otro cliente no cuenta", async () => {
    await desconectarX();
    await conectarX(arranque, CLIENTE_B);
    expect(await leer()).toMatchObject({ datos: { lectura: { tipo: "sin_conectar" } } });
  });

  test("nunca se ha leído", async () => {
    expect(await leer({}, CLIENTE_B)).toEqual({ tipo: "sin_datos", lectura: { tipo: "sin_conectar", ultima: null } });
    await quitarFuente();
    await ponerFuente(arranque, CLIENTE_A, null);
    expect(await leer()).toEqual({ tipo: "sin_datos", lectura: { tipo: "primera_lectura" } });
  });

  test.each([
    ["sin día de ciclo", {}, null, "falta_configurar"],
    ["sin gasto previo", ENTORNO, "UPDATE gasto_ciclo SET previo_micro = NULL", "falta_configurar"],
    ["con el tope alcanzado", ENTORNO, "UPDATE gasto_ciclo SET total_micro = 22000000", "tope_de_gasto"],
  ])("en pausa %s", async (_caso, entorno, sentencia, motivo) => {
    if (sentencia) await arranque.$executeRawUnsafe(sentencia);
    expect(await leer({ entorno })).toMatchObject({ datos: { lectura: { tipo: "en_pausa", motivo } } });
  });

  test("en pausa porque X retiró el permiso", async () => {
    await arranque.$executeRaw`
      INSERT INTO x_estado (cliente_id, fallas, hasta, motivo)
      VALUES (${CLIENTE_A}::text::uuid, 1, ${hace(-20).toISOString()}::text::timestamptz, 'sin_permiso')`;
    expect(await leer()).toMatchObject({ datos: { lectura: { tipo: "en_pausa", motivo: "x_sin_permiso", hasta: null } } });
  });

  test("con intervalo de una hora, a los 31 minutos ya va atrasada", async () => {
    await ponerJson(arranque, CLIENTE_A, "intervalo_lectura_min", 60);
    await quitarFuente();
    await ponerFuente(arranque, CLIENTE_A, hace(31));
    expect(await leer()).toMatchObject({ datos: { lectura: { tipo: "atrasada" }, mensaje: { nivel: null } } });
  });

  test("con otro usuario, o sin ser miembro, no se ve nada", async () => {
    await sembrar([mencion(5)]);
    await arranque.$executeRaw`DELETE FROM usuario_cliente WHERE cliente_id = ${CLIENTE_A}::text::uuid`;
    expect((await leer()).tipo).toBe("sin_datos");
  });

  test("solo lee: vale en una transacción de solo lectura", async () => {
    await expect(comoWeb(async (tx) => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      return leerAhora(tx, OPCIONES);
    })).resolves.toMatchObject({ tipo: "datos" });
  });
});

describe("responderSugerida", () => {
  const preguntar = (opcionId: string, o: Partial<OpcionesAhora> = {}, cliente = CLIENTE_A) =>
    comoWeb((tx) => responderSugerida(tx, { ...OPCIONES, ...o, opcionId }), cliente);

  test("un tema, con los datos de los mismos conteos", async () => {
    await sembrar([mencion(5), mencion(6, { autor: "2", alta: true }), mencion(9, { autor: "3", estado: "por_revisar" })]);
    expect(await preguntar("tema:corte-de-agua")).toMatchObject({
      tipo: "respondida",
      respuesta: {
        pregunta: { origen: "opcion", opcionId: "tema:corte-de-agua" },
        texto: "Hoy van 2 menciones en contra por el corte de agua, de 2 cuentas distintas, entre las 2 que ya analicé. Una es de gravedad alta.",
      },
      carga: { tipo: "datos", datos: { pendientes: { porRevisar: 1 } } },
    });
  });

  test("lo que no está en el catálogo no se reconoce, tampoco el tema de otro cliente", async () => {
    await ponerJson(arranque, CLIENTE_B, "temas", ["las vías"]);
    for (const opcionId of ["", "tema:vias", "tema:otro", "escrita", "'; DROP TABLE cliente; --"]) {
      expect(await preguntar(opcionId)).toEqual({ tipo: "no_reconocida" });
    }
  });

  test("sin ninguna lectura terminada, lo dice", async () => {
    await quitarFuente();
    expect(await preguntar("pendientes")).toMatchObject({
      respuesta: { texto: "Todavía no he terminado la primera lectura." }, carga: { tipo: "sin_datos" },
    });
  });
});

describe("lo vencido y aún sin borrar", () => {
  const comoAgente = () => conClienteDeAgente(CLIENTE_A, (tx) => cargar(tx, OPCIONES), agente);
  /** Las cuentas «1» y «2» siguen vigentes. De estas, una por lectura de la consulta; la «7» llega tras la última lectura. */
  const POR_VENCER = ["3", "4", "5", "6", "7"];

  async function sembrarTodas(): Promise<void> {
    await sembrarMencion(arranque, CLIENTE_A, mencion(5, { autor: "1" }));
    await sembrarMencion(arranque, CLIENTE_A, mencion(9, { autor: "2", estado: "pendiente" }), {
      motivo: "modelo_no_responde", ultimo_intento_en: "2030-01-15T20:00:00Z",
    });
    // Clasificada después de esa falla: si se ve, el modelo ya respondió.
    await sembrarMencion(arranque, CLIENTE_A, mencion(6, { autor: "3", alta: true }), { cerrada_en: "2030-01-15T20:10:00Z" });
    await sembrar([
      mencion(7, { autor: "4", estado: "pendiente" }),
      mencion(8, { autor: "5", estado: "por_revisar" }),
      { ...mencion(9, { autor: "6", estado: "pendiente" }), sinCola: true },
      mencion(0, { autor: "7", enContra: false }),
    ]);
  }
  /** Las políticas comparan con el reloj de la base, no con la hora de 2030 de la siembra. */
  const vencerAnalisis = () => arranque.$executeRaw`
    UPDATE analisis_mencion SET vence_en = now() - interval '1 minute'
    WHERE publicacion_id IN (SELECT id FROM publicacion WHERE autor_x_id = ANY(${POR_VENCER}::text[]))`;
  const vencerPublicaciones = () => arranque.$executeRaw`
    UPDATE publicacion SET leida_en = now() - interval '2 hours', vence_en = now() - interval '1 minute'
    WHERE autor_x_id = ANY(${POR_VENCER}::text[])`;

  /** Los valores se tomaron del código de 250ed2e15: el filtro no puede cambiar nada de lo que ya mostraba «Ahora». */
  test("la web muestra lo mismo que antes del filtro, con datos de todas las clases", async () => {
    await sembrarTodas();
    await vencerAnalisis();
    await arranque.$executeRaw`
      UPDATE publicacion SET leida_en = now() - interval '2 hours', vence_en = now() - interval '1 minute'
      WHERE autor_x_id IN ('5', '6')`;
    await sembrar([
      mencion(2, { autor: "8", tema: PUENTE, alta: true }),
      mencion(3, { autor: "9", estado: "por_revisar" }),
      { ...mencion(4, { autor: "10", estado: "pendiente" }), sinCola: true },
      mencion(70, { autor: "11" }),
      mencion(200, { autor: "12", estado: "sin_texto" }),
    ]);
    // Lo retirado: quedan la hora en punto y, si se alcanzó a analizar, sus etiquetas.
    await sembrarCortada(arranque, CLIENTE_A, new Date("2030-01-15T18:00:00Z"), { gravedad: "alta" });
    await sembrarCortada(arranque, CLIENTE_A, new Date("2030-01-15T19:00:00Z"), {
      estado: "vencida", postura: null, tema: null, gravedad: null, modelo: null, version_instrucciones: null,
      cerrada_en: "2030-01-15T19:00:00Z",
    });

    expect(await cargado()).toMatchInlineSnapshot(`
      {
        "haLeido": true,
        "lectura": {
          "tipo": "al_dia",
          "ultima": {
            "etiqueta": "15:20",
            "iso": "2030-01-15T20:20:00.000Z",
          },
        },
        "pendientes": {
          "porRevisar": 1,
          "sinAnalizar": {
            "cantidad": 5,
            "desde": {
              "etiqueta": "15:12",
              "iso": "2030-01-15T20:12:00.000Z",
            },
            "motivo": "modelo_no_responde",
          },
          "vencidas": 1,
        },
        "regla": {
          "lectura": {
            "tipo": "al_dia",
            "ultima": {
              "etiqueta": "15:20",
              "iso": "2030-01-15T20:20:00.000Z",
            },
          },
          "umbral": 10,
        },
        "resumen": {
          "ahora": 2030-01-15T20:21:00.000Z,
          "anterior": {
            "autoresEnContraOPendientes": null,
          },
          "configurado": true,
          "gravedadAlta": {
            "deAyer": 0,
            "recientes": [
              {
                "en": 2030-01-15T20:19:00.000Z,
                "tema": "la obra del puente",
              },
            ],
            "total": 2,
          },
          "hoy": {
            "analizadas": 4,
            "completo": false,
            "enContra": 4,
            "menciones": 12,
            "porRevisar": 1,
            "sinAnalizar": 5,
          },
          "parcialEn": 2030-01-15T20:21:00.000Z,
          "pendientes": {
            "masViejaEn": 2030-01-15T20:12:00.000Z,
            "porRevisar": 1,
            "sinAnalizar": 5,
            "vencidas": 1,
          },
          "temas": [
            {
              "autores": null,
              "enContra": 3,
              "enContraGravedadAlta": 1,
              "nombre": "el corte de agua",
            },
            {
              "autores": 1,
              "enContra": 1,
              "enContraGravedadAlta": 1,
              "nombre": "la obra del puente",
            },
          ],
          "tramos": [
            {
              "analizadas": 0,
              "autoresEnContra": 0,
              "autoresEnContraOPendientes": 0,
              "desde": 2030-01-15T05:00:00.000Z,
              "enContra": 0,
              "menciones": 0,
              "porRevisar": 0,
              "sinAnalizar": 0,
            },
            {
              "analizadas": 0,
              "autoresEnContra": 0,
              "autoresEnContraOPendientes": 0,
              "desde": 2030-01-15T06:00:00.000Z,
              "enContra": 0,
              "menciones": 0,
              "porRevisar": 0,
              "sinAnalizar": 0,
            },
            {
              "analizadas": 0,
              "autoresEnContra": 0,
              "autoresEnContraOPendientes": 0,
              "desde": 2030-01-15T07:00:00.000Z,
              "enContra": 0,
              "menciones": 0,
              "porRevisar": 0,
              "sinAnalizar": 0,
            },
            {
              "analizadas": 0,
              "autoresEnContra": 0,
              "autoresEnContraOPendientes": 0,
              "desde": 2030-01-15T08:00:00.000Z,
              "enContra": 0,
              "menciones": 0,
              "porRevisar": 0,
              "sinAnalizar": 0,
            },
            {
              "analizadas": 0,
              "autoresEnContra": 0,
              "autoresEnContraOPendientes": 0,
              "desde": 2030-01-15T09:00:00.000Z,
              "enContra": 0,
              "menciones": 0,
              "porRevisar": 0,
              "sinAnalizar": 0,
            },
            {
              "analizadas": 0,
              "autoresEnContra": 0,
              "autoresEnContraOPendientes": 0,
              "desde": 2030-01-15T10:00:00.000Z,
              "enContra": 0,
              "menciones": 0,
              "porRevisar": 0,
              "sinAnalizar": 0,
            },
            {
              "analizadas": 0,
              "autoresEnContra": 0,
              "autoresEnContraOPendientes": 0,
              "desde": 2030-01-15T11:00:00.000Z,
              "enContra": 0,
              "menciones": 0,
              "porRevisar": 0,
              "sinAnalizar": 0,
            },
            {
              "analizadas": 0,
              "autoresEnContra": 0,
              "autoresEnContraOPendientes": 0,
              "desde": 2030-01-15T12:00:00.000Z,
              "enContra": 0,
              "menciones": 0,
              "porRevisar": 0,
              "sinAnalizar": 0,
            },
            {
              "analizadas": 0,
              "autoresEnContra": 0,
              "autoresEnContraOPendientes": 0,
              "desde": 2030-01-15T13:00:00.000Z,
              "enContra": 0,
              "menciones": 0,
              "porRevisar": 0,
              "sinAnalizar": 0,
            },
            {
              "analizadas": 0,
              "autoresEnContra": 0,
              "autoresEnContraOPendientes": 0,
              "desde": 2030-01-15T14:00:00.000Z,
              "enContra": 0,
              "menciones": 0,
              "porRevisar": 0,
              "sinAnalizar": 0,
            },
            {
              "analizadas": 0,
              "autoresEnContra": 0,
              "autoresEnContraOPendientes": 0,
              "desde": 2030-01-15T15:00:00.000Z,
              "enContra": 0,
              "menciones": 0,
              "porRevisar": 0,
              "sinAnalizar": 0,
            },
            {
              "analizadas": 0,
              "autoresEnContra": 0,
              "autoresEnContraOPendientes": 0,
              "desde": 2030-01-15T16:00:00.000Z,
              "enContra": 0,
              "menciones": 0,
              "porRevisar": 0,
              "sinAnalizar": 0,
            },
            {
              "analizadas": 0,
              "autoresEnContra": 0,
              "autoresEnContraOPendientes": 1,
              "desde": 2030-01-15T17:00:00.000Z,
              "enContra": 0,
              "menciones": 1,
              "porRevisar": 0,
              "sinAnalizar": 0,
            },
            {
              "analizadas": 1,
              "autoresEnContra": 0,
              "autoresEnContraOPendientes": null,
              "desde": 2030-01-15T18:00:00.000Z,
              "enContra": 1,
              "menciones": 1,
              "porRevisar": 0,
              "sinAnalizar": 0,
            },
            {
              "analizadas": 1,
              "autoresEnContra": 1,
              "autoresEnContraOPendientes": null,
              "desde": 2030-01-15T19:00:00.000Z,
              "enContra": 1,
              "menciones": 2,
              "porRevisar": 0,
              "sinAnalizar": 0,
            },
            {
              "analizadas": 2,
              "autoresEnContra": 2,
              "autoresEnContraOPendientes": 8,
              "desde": 2030-01-15T20:00:00.000Z,
              "enContra": 2,
              "menciones": 8,
              "porRevisar": 1,
              "sinAnalizar": 5,
            },
          ],
          "ventana": {
            "analizadas": 2,
            "autoresEnContra": 2,
            "autoresEnContraOPendientes": null,
            "enContra": 2,
            "menciones": 8,
            "porRevisar": 1,
            "sinAnalizar": 5,
            "temas": [
              {
                "autores": 1,
                "nombre": "el corte de agua",
              },
              {
                "autores": 1,
                "nombre": "la obra del puente",
              },
            ],
          },
          "ventanaMin": 60,
          "zona": "America/Bogota",
        },
      }
    `);
  });

  test.each([
    {
      caso: "el análisis", vencer: [vencerAnalisis], parcialEn: AHORA, graves: 0,
      // Sin su análisis, lo vigente vuelve a contar como pendiente.
      ventana: { menciones: 7, analizadas: 1, enContra: 1, sinAnalizar: 6, porRevisar: 0 },
      porRevisar: 0, sinAnalizar: { cantidad: 6, motivo: "modelo_no_responde" },
    },
    {
      caso: "la publicación", vencer: [vencerPublicaciones], parcialEn: null, graves: 1,
      ventana: { menciones: 6, analizadas: 3, enContra: 2, sinAnalizar: 2, porRevisar: 1 },
      porRevisar: 1, sinAnalizar: { cantidad: 2, motivo: "en_cola" },
    },
    {
      caso: "las dos", vencer: [vencerAnalisis, vencerPublicaciones], parcialEn: null, graves: 0,
      ventana: { menciones: 2, analizadas: 1, enContra: 1, sinAnalizar: 1, porRevisar: 0 },
      porRevisar: 0, sinAnalizar: { cantidad: 1, motivo: "modelo_no_responde" },
    },
  ])("si vence $caso, el agente cuenta lo mismo que la web", async (esperado) => {
    await sembrarTodas();
    for (const vencer of esperado.vencer) await vencer();

    const web = await cargado();
    expect(await comoAgente()).toEqual(web);
    expect(web.resumen.ventana).toMatchObject(esperado.ventana);
    expect(web.resumen.parcialEn).toEqual(esperado.parcialEn);
    expect(web.resumen.gravedadAlta.total).toBe(esperado.graves);
    expect(web.pendientes).toMatchObject({ porRevisar: esperado.porRevisar, sinAnalizar: esperado.sinAnalizar });
  });
});

describe("los parámetros de la alerta", () => {
  const alta = (clave: string, valor: unknown) => (tx: Transaccion) => tx.$executeRaw`
    INSERT INTO parametro (cliente_id, clave, valor, version, autor_id, motivo)
    VALUES (${CLIENTE_B}::text::uuid, ${clave}, ${JSON.stringify(valor)}::text::jsonb, 1, ${USUARIO}::text::uuid, 'prueba')`;

  test.each([
    ["alerta_autores", 1_000], ["alerta_ventana_min", 15], ["retencion_clasificacion_dias", 7], ["temas", ["las vías"]],
    ["retencion_texto_horas", 1], ["intervalo_lectura_min", 10],
  ])("la web no puede escribir «%s»", async (clave, valor) => {
    await expect(comoWeb(alta(clave, valor), CLIENTE_B)).rejects.toThrow(/permission denied|42501/);
  });

  test("lo que guarda el operador, el agente lo lee", async () => {
    await ponerJson(arranque, CLIENTE_B, "intervalo_lectura_min", 10);
    const filas = await conClienteDeAgente(CLIENTE_B, (tx) => tx.$queryRaw<unknown[]>`SELECT clave FROM parametro ORDER BY clave`, agente);
    expect(filas).toEqual([{ clave: "intervalo_lectura_min" }]);
  });
});
