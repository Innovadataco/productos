/** Cambia en la base la sesión de una persona inventada: cerrarla desde otro equipo, o dejar pasar el tiempo. */
import { PrismaClient } from "@prisma/client";
import type { Persona } from "./cuentas";

/** El dueño de la base de pruebas, con su clave pública de desarrollo: solo él atrasa las horas de una sesión. */
export const DUENO = "postgresql://vigia_dev:vigia_dev@127.0.0.1:5440/vigia_entrada_test?schema=public";

async function conLaBase(hacer: (db: PrismaClient) => Promise<number>): Promise<void> {
  const db = new PrismaClient({ datasourceUrl: DUENO });
  try {
    if ((await hacer(db)) !== 1) throw new Error("La persona de la prueba no tenía una sola sesión.");
  } finally {
    await db.$disconnect();
  }
}

/** La cookie del navegador no cambia: es la base la que ya no la reconoce. */
export const cerrarEnLaBase = ({ usuarioId }: Persona) =>
  conLaBase((db) => db.$executeRaw`UPDATE sesion SET cerrada_en = clock_timestamp() WHERE usuario_id = ${usuarioId}::uuid`);

/** Sin disparadores: el que impide alargar una sesión tampoco deja retroceder sus horas. */
export const pasarMinutos = ({ usuarioId }: Persona, minutos: number) =>
  conLaBase(async (db) => {
    const [, cambiadas] = await db.$transaction([
      db.$executeRawUnsafe("SET LOCAL session_replication_role = replica"),
      db.$executeRaw`UPDATE sesion SET creada_en = creada_en - make_interval(mins => ${minutos}::int),
        ultimo_uso = ultimo_uso - make_interval(mins => ${minutos}::int),
        vence_en = vence_en - make_interval(mins => ${minutos}::int) WHERE usuario_id = ${usuarioId}::uuid`,
    ]);
    return cambiadas;
  });
