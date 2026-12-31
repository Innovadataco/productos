import { contratoDelContador } from "./apoyo/contrato-contador";
import { crearContadorMemoria } from "./apoyo/contador-memoria";

contratoDelContador("en memoria", async (ajustes) => crearContadorMemoria(ajustes).contador);
