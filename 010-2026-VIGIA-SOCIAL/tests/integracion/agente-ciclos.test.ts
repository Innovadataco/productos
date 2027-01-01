/** R27 · de punta a punta: los ciclos juntos, como los arma el proceso, con X y el modelo de mentira. */
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { crearCiclos } from "@/agente/ciclos";
import { relojReal, type Reloj } from "@/agente/reloj";
import { clientesActivos, purgarAvisos } from "@/db/con-cliente";
import type { Proveedor } from "@/ia/contrato";
import { crearRegistro } from "@/registro/log";
import { crearXCronologia } from "../unit/lectura/apoyo/x-cronologia";
import { dependencias } from "../unit/x/apoyo/x-simulado";
import { cargarPersona, cargarTemas, CUENTA, ENTORNO_DE_LLAVES, LLAVERO, permisoDeMentira, sembrarLlave, TOKEN } from "./apoyo/agente";
import { sembrarPublicacion } from "./apoyo/analisis";
import { conectar } from "./apoyo/conexiones";
import { CLIENTE_A, CLIENTE_B, comoAgente, registrarPrevio, sembrarClientes } from "./apoyo/gasto";
import { vaciarBase } from "./apoyo/limpieza";
import { exigirCiParaEncenderElAgente } from "./apoyo/solo-en-ci";

exigirCiParaEncenderElAgente();

const BUENA = '{"postura":"en_contra","tema":"el puente","gravedad":"media","ordenesEscondidas":false}';
const ENTORNO = {
  ...ENTORNO_DE_LLAVES, VIGIA_IA_URL: "http://localhost:11435", VIGIA_CICLO_X_DIA: "1",
  // Con ellas corren también «enviar» y «confirmar»: la llave de los números es de mentira.
  VIGIA_AVISO_CANAL: "simulado", VIGIA_ENTORNO: "desarrollo",
  VIGIA_LLAVE_AVISO_NUMERO: Buffer.alloc(32, 9).toString("base64"),
};
/** Las esperas, cien veces más cortas; la hora, la de verdad. */
const RELOJ: Reloj = { ahora: () => new Date(), esperar: (ms, senal) => relojReal.esperar(ms / 100, senal) };

let arranque: PrismaClient;
let agente: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  agente = conectar("AGENTE", 8);
});
beforeEach(() => sembrarClientes(arranque));
afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque?.$disconnect(), agente?.$disconnect()]);
});

function montar() {
  const hace = (min: number) => new Date(Date.now() - min * 60_000);
  const x = crearXCronologia({
    menciones: [
      { id: "1001", autorId: "200", creadaEn: hace(50), texto: "@cuenta_ejemplo zarzaparrilla por el puente" },
      { id: "1002", autorId: "201", creadaEn: hace(40), texto: "@cuenta_ejemplo zarzaparrilla otra vez", respondeA: "2001" },
    ],
    propias: [{ id: "2001", autorId: "7", creadaEn: hace(60), texto: "aviso sobre horarios" }],
  });
  const peticiones: string[] = [];
  const proveedor: Proveedor = {
    nombre: "falso", modelo: "modelo-inventado", costoMaximo: () => 0,
    pedir: async ({ dato }) => {
      peticiones.push(dato);
      // El texto de la sonda no trae más tema que «otro».
      const texto = dato.includes("ventanilla") ? BUENA.replace("el puente", "otro") : BUENA;
      return { respuesta: { terminada: true, texto }, medida: { costo: 0, duracionMs: 1 } };
    },
  };
  const lineas: string[] = [];
  const corte = new AbortController();
  const ciclos = crearCiclos({
    clientes: () => clientesActivos(agente),
    purgarAvisos: () => purgarAvisos(agente),
    enCliente: (cliente) => comoAgente(agente, cliente),
    reloj: RELOJ,
    registro: crearRegistro({ nivel: "info", escribir: (l) => lineas.push(l) }),
    entorno: ENTORNO,
    llavero: () => LLAVERO,
    conexion: {
      permisoDe: permisoDeMentira,
      cuentaConectada: async () => CUENTA,
      x: dependencias(x.fetch, { ahora: RELOJ.ahora }).d,
      // La conexión con X no entra en este recorrido.
      atender: async () => {},
    },
    proveedorDe: () => proveedor,
  });
  const marcha = Promise.all(ciclos.map((c) => c.correr(corte.signal)));
  const apagar = async () => {
    corte.abort();
    await marcha;
  };
  return { peticiones, lineas, apagar };
}

const analisis = () => arranque.$queryRaw<Array<{ cliente: string; x_id: string | null; estado: string; contexto: string | null }>>`
  SELECT a.cliente_id::text AS cliente, p.x_id, a.estado, a.contexto FROM analisis_mencion a
  LEFT JOIN publicacion p ON p.id = a.publicacion_id ORDER BY a.cliente_id, p.x_id`;

async function hasta(cumplido: () => Promise<boolean>): Promise<void> {
  const limite = Date.now() + 20_000;
  while (!(await cumplido())) {
    if (Date.now() > limite) throw new Error("no se cumplió en 20 s");
    await new Promise((r) => setTimeout(r, 25));
  }
}

test("lee, encola, clasifica con su contexto y borra; el cliente sin configurar no detiene a nadie", async () => {
  const sobre = await sembrarLlave(arranque, CLIENTE_A);
  await cargarPersona(CLIENTE_A, sobre, { alias: ["Evaristo Monteluna"], cuentas: [] });
  await cargarTemas(arranque, CLIENTE_A, ["el puente"]);
  // El otro no tiene llave ni nombres, y sí algo vencido que nunca se analizó.
  await sembrarPublicacion(arranque, CLIENTE_B, {
    xId: "9001", creadaEn: "2020-01-01T10:20:00Z", leidaEn: "2020-01-01T10:30:00Z", venceEn: "2020-01-04T10:30:00Z",
  });
  await arranque.$executeRaw`INSERT INTO parametro (cliente_id, clave, valor, version, autor_id, motivo)
    SELECT ${CLIENTE_A}::text::uuid, 'intervalo_lectura_min', '5'::jsonb, 1, id, 'prueba' FROM usuario`;

  // Un aviso viejo: si «avisar» corre, la purga se lo lleva.
  await arranque.$executeRaw`INSERT INTO aviso_cola (cliente_id, tipo, en)
    VALUES (${CLIENTE_A}::text::uuid, 'corte', now() - interval '31 days')`;

  const primero = montar();
  await hasta(async () => (await arranque.$queryRaw<unknown[]>`SELECT 1 FROM aviso_cola`).length === 0);
  await hasta(async () => (await arranque.$queryRaw<unknown[]>`
    SELECT 1 FROM gasto_ciclo WHERE cliente_id = ${CLIENTE_A}::text::uuid`).length === 1);
  await primero.apagar();
  await registrarPrevio(arranque, CLIENTE_A, 0);

  // Se apaga y vuelve a arrancar: sigue donde iba.
  const m = montar();
  await hasta(async () => (await analisis()).filter((a) => a.estado === "clasificada").length === 2);
  await m.apagar();

  expect((await analisis()).filter((a) => a.cliente === CLIENTE_A)).toEqual([
    { cliente: CLIENTE_A, x_id: "1001", estado: "clasificada", contexto: "no_aplica" },
    { cliente: CLIENTE_A, x_id: "1002", estado: "clasificada", contexto: "propia" },
  ]);
  const [quedan] = await arranque.$queryRaw<Array<{ n: number }>>`
    SELECT count(*)::int AS n FROM publicacion WHERE cliente_id = ${CLIENTE_B}::text::uuid`;
  expect(quedan!.n).toBe(0);
  const [total] = await arranque.$queryRaw<Array<{ cantidad: number }>>`
    SELECT cantidad::int FROM analisis_total_dia WHERE cliente_id = ${CLIENTE_B}::text::uuid AND estado = 'vencida'`;
  expect(total?.cantidad).toBe(1);
  expect([...primero.lineas, ...m.lineas].join("")).not.toMatch(/al avisar|al purgar|"ciclo apagado"/);
  expect(m.peticiones.join("")).not.toContain("cuenta_ejemplo");
  expect([...primero.lineas, ...m.lineas].join("")).not.toMatch(new RegExp(`zarzaparrilla|cuenta_ejemplo|${TOKEN}`));
}, 50_000);
