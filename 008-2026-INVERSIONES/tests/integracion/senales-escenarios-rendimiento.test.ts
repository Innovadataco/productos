// E3b (b) · B3 · I4 (i) · RENDIMIENTO de la señal 8 con una especie de ~2.500 cierres en la ventana (15 años sembrados, 3.780 días hábiles, con el destino de una escisión), contra la base de PRUEBAS (solo `inversiones_test`).
// Lo que se EXIGE es por CUENTA, que no depende de la máquina: (1) el lector trae solo la ventana de 10 años (las filas de la especie y las del destino son exactamente las de la ventana, y NO las 3.780 sembradas);
// (2) el trabajo del motor (trayectorias × ruedas hasta el horizonte × posiciones proyectadas) es ≤ 1 % de `MAX_PASOS`. El reloj va aparte: un techo AMPLIO de 3 s para el recorrido completo (lector + motor + la 8 + `calcularTodo`),
// frente a los 30 s de la transacción; los tiempos medidos salen por consola («MEDIDA-I4 …»). Ninguna mutación rompe un límite de tiempo: las que muerden son la cuenta de filas (quitar `gte: inicioDeLaHistoria` da 3.780) y la de pasos.
// Datos FICTICIOS; lo que se siembra se retira al final.
import { PrismaClient, Prisma } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const motor = vi.hoisted(() => ({ trabajos: [] as { N: number; ruedas: number; K: number; pasos: number }[] }));
vi.mock("@/proyecciones/simulacion", async (importar) => {
  const real = await importar<typeof import("@/proyecciones/simulacion")>();
  return {
    ...real,
    simularTrayectorias: (...a: Parameters<typeof real.simularTrayectorias>) => {
      const t = real.simularTrayectorias(...a);
      const [h, , p] = a;
      const ruedas = t.plan.ruedasHasta[p.horizonteMeses]!;
      motor.trabajos.push({ N: t.N, ruedas, K: Math.max(h.K, 1), pasos: t.N * ruedas * Math.max(h.K, 1) });
      return t;
    },
  };
});

import { enSoloLectura } from "@/conciliacion/leer";
import { reiniciarTurnoParaPruebas } from "@/app/proyecciones/turno";
import { TRAYECTORIAS_PANTALLA } from "@/app/proyecciones/controles";
import { calcularTodo } from "@/operar/decision/calcular";
import { correrEscenarios } from "@/operar/senales-servidor/corrida-escenarios";
import { leerEntradasDeEscenarios } from "@/operar/senales-servidor/leer-escenarios";
import { senalEscenarios } from "@/operar/senales/escenarios";
import { senalNoPerder } from "@/operar/senales/no-perder";
import { MAX_PASOS, inicioDeLaHistoria } from "@/proyecciones/metodo";
import { entradaCalcular } from "../unit/operar/decision/apoyo/calculos.ficticio";
import { dosLados } from "../unit/operar/senales/apoyo/tarifas.ficticio";
import { crearEntorno, D, diasHabilesHasta, HOY, type Entorno } from "./apoyo/escenarios-dueno";

const db = new PrismaClient();
const ULTIMO = new Date("2027-12-30T00:00:00Z");
const DIAS_SEMBRADOS = 3780; // ≈ 15 años de ruedas
const TECHO_MS = 3_000;
const TOPE_PASOS = MAX_PASOS * 0.01;
let entorno: Entorno;
let origen: { id: string; nemotecnico: string };
let enVentanaOrigen = 0;
let enVentanaDestino = 0;

beforeAll(async () => {
  entorno = await crearEntorno(db, "rd");
  const dias = await diasHabilesHasta(db, ULTIMO, DIAS_SEMBRADOS);
  const limite = inicioDeLaHistoria(HOY).getTime();
  enVentanaOrigen = dias.filter((d) => d.getTime() >= limite).length;
  origen = await entorno.especie("O", dias);
  // El destino de una escisión: los últimos 260 días hábiles (la escisión es 1 día antes del primero).
  const diasDestino = dias.slice(-260);
  enVentanaDestino = diasDestino.length;
  const destino = await entorno.especie("D", diasDestino, (j) => D((900 + 0.3 * j + 3 * Math.cos(j)).toFixed(2)));
  await db.eventoCorporativo.create({ data: { tipo: "ESCISION", fecha: dias.at(-261)!, origenId: origen.id, destinoId: destino.id, razon: new Prisma.Decimal("0.2") } });
}, 300_000);
afterAll(async () => {
  await entorno.limpiar();
  await db.$disconnect();
}, 180_000);

const ms = (t0: number): number => Math.round((performance.now() - t0) * 10) / 10;

describe("I4 (i) · una especie de ~2.500 cierres en la ventana", () => {
  it("la ventana es de 10 años: se siembran 3.780 días y el lector trae solo los de la ventana (origen y destino), por CUENTA", async () => {
    expect(DIAS_SEMBRADOS).toBe(3780);
    const e = await enSoloLectura(db, (tx) => leerEntradasDeEscenarios(tx, HOY, { instrumentoId: origen.id, nemotecnico: origen.nemotecnico, cantidad: 0n }));
    const accion = e.posiciones[0]!;
    if (accion.tipo !== "ACCION") throw new Error("se esperaba una acción");
    const filasDelDestino = Object.values(e.cierresDestino).reduce((n, c) => n + c.length, 0);
    expect(accion.cierres.length, "filas del origen: las de la ventana de 10 años").toBe(enVentanaOrigen);
    expect(accion.cierres.length, "no las 3.780 sembradas").toBeLessThan(3_000);
    expect(accion.cierres.length, "≈ 10 años de ruedas").toBeGreaterThan(2_400);
    expect(filasDelDestino).toBe(enVentanaDestino);
    expect(e.escisiones).toHaveLength(1);
    console.log(`MEDIDA-I4 filas_origen=${accion.cierres.length} filas_destino=${filasDelDestino} sembradas=${DIAS_SEMBRADOS}`);
  });

  it("el motor trabaja ≤ 1 % de MAX_PASOS (trayectorias × ruedas × posiciones) y el recorrido completo cabe en 3 s; los tiempos se reportan", async () => {
    const corridas: { lectura: number; motor: number; ocho: number; calcularTodo: number; total: number; pasos: number }[] = [];
    for (let i = 0; i < 3; i++) {
      reiniciarTurnoParaPruebas();
      motor.trabajos = [];
      const tTotal = performance.now();
      let t = performance.now();
      await enSoloLectura(db, (tx) => leerEntradasDeEscenarios(tx, HOY, { instrumentoId: origen.id, nemotecnico: origen.nemotecnico, cantidad: 0n }));
      const lectura = ms(t);
      t = performance.now();
      const corrida = await enSoloLectura(db, (tx) => correrEscenarios(tx, { usuarioId: `u-i4-${i}`, hoy: HOY, instrumentoId: origen.id, nemotecnico: origen.nemotecnico, cantidad: 0n, precioActual: null, cierrePosicion: null, ahoraMs: Date.now() }));
      const lecturaMasMotor = ms(t);
      expect(corrida.estado).toBe("CORRIDA");
      if (corrida.estado !== "CORRIDA" || corrida.escenarios.estado !== "OK") throw new Error("se esperaba OK");
      t = performance.now();
      const orden = { lado: "COMPRA", cantidad: 10n, precio: D("2000"), tarifas: dosLados() } as const;
      const senal = senalEscenarios({ corrida, orden: { ...orden, noPerder: senalNoPerder(orden) } });
      const ocho = ms(t);
      expect(senal.estado).toBe("INFORMATIVA");
      t = performance.now();
      calcularTodo(entradaCalcular({ escenarios: corrida.escenarios as never }, {}, []));
      const todo = ms(t);
      const total = ms(tTotal);
      expect(motor.trabajos, "UNA corrida del motor en el recorrido (la de `correrEscenarios`)").toHaveLength(1);
      const { pasos, N, K } = motor.trabajos[0]!;
      expect(N).toBe(TRAYECTORIAS_PANTALLA);
      expect(K).toBe(1);
      expect(pasos, "trabajo del motor").toBeGreaterThan(0);
      expect(pasos, "≤ 1 % de MAX_PASOS").toBeLessThanOrEqual(TOPE_PASOS);
      expect(total, "techo amplio").toBeLessThan(TECHO_MS);
      corridas.push({ lectura, motor: Math.round((lecturaMasMotor - lectura) * 10) / 10, ocho, calcularTodo: todo, total, pasos });
    }
    for (const [i, c] of corridas.entries()) console.log(`MEDIDA-I4 corrida=${i + 1} lectura_ms=${c.lectura} lectura+motor_ms=${c.motor + c.lectura} motor_aprox_ms=${c.motor} senal8_ms=${c.ocho} calcularTodo_ms=${c.calcularTodo} total_ms=${c.total} pasos=${c.pasos} (${((c.pasos / MAX_PASOS) * 100).toFixed(3)} % de MAX_PASOS)`);
  });
});
