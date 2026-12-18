// E3b (a) · cierre de MEDIUM-1 y MEDIUM-2 de la revisión: la marca «precio de trii escrito por Jelk» se DECIDE EN UN SOLO SITIO (`leerPedidoSimulacion`: valor EXACTO «SI», con precio actual y SIN `instanteYahoo`)
// y todo lo demás deriva de ese booleano: `recibidasDe` escribe la clave solo cuando es true, y `bandaDeLaOrden` / la lectura de la fila la reciben ya decidida. Prueba de punta a punta:
// leerPedidoSimulacion -> recibidasDe -> copiarEntradasDueno -> armarFilaDueno -> leerFilaGuardada, con valores que `sinControles` limpia («SI\n», cero ancho) y con `instanteYahoo`. Datos inventados.
import { describe, expect, it } from "vitest";
import { copiarEntradasDueno, copiarPrecioDueno, copiarResultadoDueno, copiarSenalesDueno, copiarVersionesDueno, copiarVistaDueno } from "@/operar/guardadas/dto-dueno";
import { armarFilaDueno, ErrorFilaSimulacion } from "@/operar/guardadas/fila";
import { huellaSimulacion } from "@/operar/guardadas/huella";
import { recibidasDe } from "@/operar/guardadas/recibidas";
import { leerFilaGuardada } from "@/operar/guardadas/senales-guardadas";
import type { EntradasGuardadas, PrecioUsado } from "@/operar/guardadas/tipos";
import { versionesDeDueno } from "@/operar/guardadas/versiones";
import { leerPedidoSimulacion, type PedidoSimulacion } from "@/operar/pantalla/entrada";
import { CLAVE_PRECIO_ESCRITO } from "@/operar/pantalla/marca-precio-escrito";
import { filaDelLector } from "../senales/apoyo/lector-umbrales.ficticio";
import { entradasFicticias, precioFicticio } from "./apoyo/fila.ficticio";
import { UMBRALES_FICTICIOS } from "./apoyo/fila-v6.ficticio";
import { conBandaEnPuntas, filaV7, LISTA_V7_FICTICIA } from "./apoyo/fila-v7.ficticio";

const INSTANTE = "2027-03-02T15:25:00.000Z";
const FILA_MARCADA = await filaDelLector({ ...UMBRALES_FICTICIOS, puntasBandaPct: 1, puntasBandaToleranciaPct: 0.5 });
const BASE_VERSIONES = { instanteCalculo: new Date("2027-03-02T15:26:40.000Z"), hoy: new Date("2027-03-02T00:00:00Z"), cierre: null, tarifas: {}, semilla: 1, trayectorias: 2 };
const PRECIO_YAHOO: PrecioUsado = { ...precioFicticio(), fuente: "YAHOO", instanteBarra: INSTANTE, origenYahoo: "BARRA", avisoYahoo: null };
const CERO_ANCHO = "​";

const cuerpo = (extra: Record<string, unknown>) => ({ instrumentoId: "ficticia-a", lado: "COMPRAR", cantidad: "100", precioLimite: "1.500,5", comisionista: "TRII", saldoComisionista: "", precioActual: "1.499", ...extra });
function pedidoDe(extra: Record<string, unknown>): PedidoSimulacion {
  const r = leerPedidoSimulacion(cuerpo(extra));
  if (r === null || !r.ok) throw new Error("el pedido de la prueba debe ser válido");
  return r.valor;
}
/** Lo que guarda `entradasDe` (simular-y-guardar.ts) con la misma `recibidasDe`; el precio actual del pedido y su lista de recortadas. */
function entradasDelPedido(pedido: PedidoSimulacion): EntradasGuardadas {
  const { recibidas, recortadas } = recibidasDe(pedido);
  return { ...entradasFicticias(null), precioActual: pedido.precioActual === null ? null : pedido.precioActual.toFixed(), recibidas, ...(recortadas.length === 0 ? {} : { recortadas }) };
}
const resultadoDe = (banda: "REVISADA" | "SIN_PRECIO_TRII") =>
  copiarResultadoDueno({
    tecnica: copiarVistaDueno({ tipo: "DUENO", especies: [{ nemotecnico: "FICTICIA-A", cantidadAntes: "1", cantidadDespues: "2" }], valorOrden: "$ 1", comision: { fuente: "TARIFA", valor: null, texto: "t" }, notas: [], decision: { sinCifras: "PASA_DEL_TOPE" }, condiciones: "c" } as never),
    decisionEnviada: true,
    decisionNoEnviada: null,
    degradadas: [],
    senales: copiarSenalesDueno({ lista: conBandaEnPuntas(banda).map((l) => ({ ...l, color: "NEUTRO" })), historia: { usados: 3, noVerificados: 1 } } as never),
  });
/**
 * Las partes del escritor tal como las arma la ruta: la señal 7 se calcula con lo que decidió el PEDIDO (REVISADA si trae la marca, SIN_PRECIO_TRII si no) y las entradas salen de `recibidasDe`.
 * Si la marca se decidiera con otro valor, las dos mitades de la fila se contradirían.
 */
function partesDelPedido(pedido: PedidoSimulacion, precio: PrecioUsado = precioFicticio()) {
  return {
    entradas: copiarEntradasDueno(entradasDelPedido(pedido), FILA_MARCADA),
    precio: copiarPrecioDueno(precio),
    versiones: copiarVersionesDueno(versionesDeDueno(BASE_VERSIONES, null), FILA_MARCADA),
    resultado: resultadoDe(pedido.precioEscritoPorDueno === true ? "REVISADA" : "SIN_PRECIO_TRII"),
  };
}
const laLeida = (fila: ReturnType<typeof armarFilaDueno>) => leerFilaGuardada({ ...fila, id: "x", numero: "SIM-000001", creadaEn: "2027-03-02T15:26:40.000Z", usuarioId: "u-ficticio" });
function falloDeArmar(fn: () => unknown): string {
  try {
    fn();
    return "NO_LANZA";
  } catch (e) {
    return e instanceof ErrorFilaSimulacion ? `${e.code}:${e.campo}` : `OTRO:${String(e)}`;
  }
}

describe("MEDIUM-1 · una sola decisión de la marca: el valor que limpia `recibidas` no decide nada", () => {
  it("CONTROL POSITIVO · el valor exacto «SI»: el pedido, `recibidas`, la banda y la fila dicen lo mismo (escrito por Jelk)", () => {
    const pedido = pedidoDe({ [CLAVE_PRECIO_ESCRITO]: "SI" });
    expect(pedido.precioEscritoPorDueno).toBe(true);
    expect(recibidasDe(pedido).recibidas).toMatchObject({ [CLAVE_PRECIO_ESCRITO]: "SI" });
    const partes = partesDelPedido(pedido);
    expect(partes.entradas.banda.precioTrii).toEqual({ precio: "1499", escritoPorJelk: true });
    const fila = armarFilaDueno(partes);
    expect((fila.entradas as unknown as { banda: { precioTrii: unknown } }).banda.precioTrii).toEqual({ precio: "1499", escritoPorJelk: true });
    expect(laLeida(fila).huella).toBe(fila.huella);
  });

  it.each([
    ["salto de línea final", "SI\n"],
    ["cero ancho al final", `SI${CERO_ANCHO}`],
    ["cero ancho en medio", `S${CERO_ANCHO}I`],
    ["marca de dirección (bidi)", "SI‮"],
    ["espacios alrededor", " SI "],
    ["minúscula", "si"],
  ])("%s: el pedido NO trae la marca, `recibidas` no guarda la clave y la fila entera sale coherente (sin precio de trii; la señal 7 sin banda)", (_n, valor) => {
    const pedido = pedidoDe({ [CLAVE_PRECIO_ESCRITO]: valor });
    expect(pedido.precioEscritoPorDueno).toBeUndefined();
    const partes = partesDelPedido(pedido);
    // Sin la decisión única, aquí se llegaba a FORMA (la banda con precio de trii y las puntas SIN_PRECIO_TRII: un 500 para el dueño) o a una fila que mentía.
    expect(falloDeArmar(() => armarFilaDueno(partes))).toBe("NO_LANZA");
    expect(partes.entradas.banda.precioTrii).toBeNull();
    const fila = armarFilaDueno(partes);
    expect((fila.entradas as unknown as { banda: { precioTrii: unknown } }).banda.precioTrii).toBeNull();
    expect(laLeida(fila).huella).toBe(fila.huella);
    const { recibidas, recortadas } = recibidasDe(pedido);
    expect(Object.keys(recibidas)).not.toContain(CLAVE_PRECIO_ESCRITO);
    expect(recortadas).not.toContain(CLAVE_PRECIO_ESCRITO);
  });

  it("sin la clave: el mismo resultado que con un valor que no es «SI» (la clave no existe en `recibidas`)", () => {
    const sin = recibidasDe(pedidoDe({}));
    const con = recibidasDe(pedidoDe({ [CLAVE_PRECIO_ESCRITO]: "SI\n" }));
    expect(con).toEqual(sin);
  });

  it("la clave en «SI» sin precio actual escrito: el pedido no trae la marca y `recibidas` no la guarda", () => {
    const pedido = pedidoDe({ precioActual: "", [CLAVE_PRECIO_ESCRITO]: "SI" });
    expect(pedido.precioEscritoPorDueno).toBeUndefined();
    expect(Object.keys(recibidasDe(pedido).recibidas)).not.toContain(CLAVE_PRECIO_ESCRITO);
  });

  it("un valor larguísimo en la clave de la marca tampoco deja rastro: ni en `recibidas` ni en `recortadas`", () => {
    const pedido = pedidoDe({ [CLAVE_PRECIO_ESCRITO]: "x".repeat(500) });
    const { recibidas, recortadas } = recibidasDe(pedido);
    expect(Object.keys(recibidas)).not.toContain(CLAVE_PRECIO_ESCRITO);
    expect(recortadas).toEqual([]);
  });

  it("`recibidasDe` solo escribe la clave de la marca con el valor «SI»: nunca otra cosa (barrido de entradas limpiables)", () => {
    for (const valor of ["SI", "SI\n", `SI${CERO_ANCHO}`, " SI ", "si", "NO", "", "SI SI", "SI\t"]) {
      const v = recibidasDe(pedidoDe({ [CLAVE_PRECIO_ESCRITO]: valor })).recibidas[CLAVE_PRECIO_ESCRITO];
      expect(v === undefined || v === "SI", JSON.stringify(valor)).toBe(true);
    }
  });

  it("`recibidasDe` no cambia nada más de lo recibido: las otras claves salen igual con y sin la marca", () => {
    const sin = recibidasDe(pedidoDe({})).recibidas;
    const con = { ...recibidasDe(pedidoDe({ [CLAVE_PRECIO_ESCRITO]: "SI" })).recibidas };
    delete (con as Record<string, string>)[CLAVE_PRECIO_ESCRITO];
    expect(con).toEqual(sin);
  });
});

describe("MEDIUM-2 · la marca junto a `instanteYahoo` se IGNORA (fail-safe): el precio es de Yahoo, no escrito por Jelk", () => {
  it("la combinación sigue siendo un pedido válido (9 claves) pero sin la marca; `crudo` conserva lo recibido", () => {
    const pedido = pedidoDe({ instanteYahoo: INSTANTE, [CLAVE_PRECIO_ESCRITO]: "SI" });
    expect(pedido.precioEscritoPorDueno).toBeUndefined();
    expect(pedido.instanteYahoo).toBe(INSTANTE);
    expect(Object.keys(pedido.crudo)).toHaveLength(9);
  });
  it("con la punta (12 claves) también se ignora", () => {
    const pedido = pedidoDe({ puntaCompra: "1.295", puntaVenta: "1.305", puntaHora: "10:35", instanteYahoo: INSTANTE, [CLAVE_PRECIO_ESCRITO]: "SI" });
    expect(pedido.precioEscritoPorDueno).toBeUndefined();
    expect(Object.keys(pedido.crudo)).toHaveLength(12);
  });
  it("CONTROL POSITIVO · la misma marca SIN `instanteYahoo` sí cuenta", () => {
    expect(pedidoDe({ [CLAVE_PRECIO_ESCRITO]: "SI" }).precioEscritoPorDueno).toBe(true);
  });
  it("de punta a punta: `recibidas` no guarda la marca, la banda sale SIN precio de trii y la fila (con precio de Yahoo y la señal 7 SIN_PRECIO_TRII) se arma y se lee", () => {
    const pedido = pedidoDe({ instanteYahoo: INSTANTE, [CLAVE_PRECIO_ESCRITO]: "SI" });
    expect(Object.keys(recibidasDe(pedido).recibidas)).not.toContain(CLAVE_PRECIO_ESCRITO);
    const partes = partesDelPedido(pedido, PRECIO_YAHOO);
    expect(partes.entradas.banda.precioTrii).toBeNull();
    const fila = armarFilaDueno(partes);
    expect(fila.precio).toMatchObject({ fuente: "YAHOO" });
    expect((fila.entradas as unknown as { banda: { precioTrii: unknown } }).banda.precioTrii).toBeNull();
    expect(laLeida(fila).huella).toBe(fila.huella);
  });
});

describe("MEDIUM-2 · segunda capa en la fila: `precio.fuente` YAHOO exige `entradas.banda.precioTrii` nulo", () => {
  /** Las partes con la marca bien puesta (como si el pedido la hubiera decidido) pero con el precio de Yahoo: la combinación que el servidor ya no produce. */
  const partesConMarcaYYahoo = () => {
    const base = entradasFicticias(null);
    return { ...partesDelPedido(pedidoDe({ [CLAVE_PRECIO_ESCRITO]: "SI" }), PRECIO_YAHOO), entradas: copiarEntradasDueno({ ...base, recibidas: { ...base.recibidas, [CLAVE_PRECIO_ESCRITO]: "SI" } }, FILA_MARCADA) };
  };
  it("el escritor rechaza la fila con fuente YAHOO y precio de trii marcado: FORMA en `entradas.banda`", () => {
    expect(falloDeArmar(() => armarFilaDueno(partesConMarcaYYahoo()))).toBe("FORMA:entradas.banda");
  });
  it("CONTROL POSITIVO · la misma fila con fuente distinta de YAHOO (ESCRITO_TRII) y la marca, sí se arma", () => {
    const base = entradasFicticias(null);
    const partes = { ...partesDelPedido(pedidoDe({ [CLAVE_PRECIO_ESCRITO]: "SI" })), entradas: copiarEntradasDueno({ ...base, recibidas: { ...base.recibidas, [CLAVE_PRECIO_ESCRITO]: "SI" } }, FILA_MARCADA) };
    expect(falloDeArmar(() => armarFilaDueno(partes))).toBe("NO_LANZA");
  });
  it("la lectura de una fila v7 guardada con fuente YAHOO y precio de trii marcado también da FORMA en `entradas.banda`", () => {
    const f = filaV7() as unknown as Record<string, any>;
    f.precio = { ...f.precio, fuente: "YAHOO", instanteBarra: INSTANTE, origenYahoo: "BARRA", avisoYahoo: null };
    f.huella = huellaSimulacion({ formato: f.formato, entradas: f.entradas, precio: f.precio, versiones: f.versiones });
    expect(falloDeArmar(() => leerFilaGuardada(f))).toBe("FORMA:entradas.banda");
  });
  it("CONTROL POSITIVO · la lectura con fuente YAHOO y la banda SIN precio de trii (puntas SIN_PRECIO_TRII) se lee", () => {
    const f = filaV7({ banda: { precioTrii: null, bandaPct: "10", toleranciaPct: "0.5" } }) as unknown as Record<string, any>;
    f.precio = { ...f.precio, fuente: "YAHOO", instanteBarra: INSTANTE, origenYahoo: "BARRA", avisoYahoo: null };
    f.huella = huellaSimulacion({ formato: f.formato, entradas: f.entradas, precio: f.precio, versiones: f.versiones });
    expect(falloDeArmar(() => leerFilaGuardada(f))).toBe("NO_LANZA");
  });
  it("el ejemplo dorado de la lista v7 sigue siendo el de siempre (la regla no toca otras fuentes)", () => {
    expect(LISTA_V7_FICTICIA).toHaveLength(8);
    expect(falloDeArmar(() => leerFilaGuardada(filaV7()))).toBe("NO_LANZA");
  });
});
