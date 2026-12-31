import { contratoDelAlmacenDeConexion } from "./apoyo/contrato-almacen-conexion";
import { crearEscenarioMemoria } from "./apoyo/almacen-memoria";

contratoDelAlmacenDeConexion("memoria", async (o) => crearEscenarioMemoria(o));
