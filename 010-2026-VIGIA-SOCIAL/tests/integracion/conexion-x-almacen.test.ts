/** La MISMA batería del almacén en memoria, contra PostgreSQL con los roles reales y dos conexiones por rol. */
import { afterAll, beforeAll } from "vitest";
import { contratoDelAlmacenDeConexion } from "../unit/conexion-x/apoyo/contrato-almacen-conexion";
import { conectar } from "./apoyo/conexiones";
import { fabricaEnBase, type Roles } from "./apoyo/conexion-x";
import { vaciarBase } from "./apoyo/limpieza";

let roles: Roles;

beforeAll(() => {
  roles = {
    arranque: conectar("ARRANQUE"),
    webs: [conectar("APP", 4), conectar("APP", 4)],
    agentes: [conectar("AGENTE", 1), conectar("AGENTE", 1)],
    migrador: conectar("MIGRADOR", 1),
  };
});

afterAll(async () => {
  if (!roles) return;
  await vaciarBase(roles.arranque);
  await Promise.all([roles.arranque, roles.migrador, ...roles.webs, ...roles.agentes].map((db) => db.$disconnect()));
});

contratoDelAlmacenDeConexion("PostgreSQL", fabricaEnBase(() => roles));
