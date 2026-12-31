import { crearAlmacenMemoria } from "./apoyo/almacen-memoria";
import { contratoDelAlmacen } from "./apoyo/contrato-almacen";

contratoDelAlmacen("memoria", async (o) => crearAlmacenMemoria(o));
