// Sonda de memoria para las pruebas que NO prueban el tope de RSS.
// El lector corta la pasada cuando el RSS real del proceso supera el tope (256 MiB). Un proceso de
// pruebas que antes infló su memoria (p. ej. la prueba de un millón de respuestas) o un CI con otro
// recolector de basura harían que esas pruebas vieran la pasada cortada por una causa ajena a lo que
// prueban. Con esta sonda el resultado del lector no depende de la memoria real de quien corre las pruebas.
export const SIN_RSS = () => 0;
