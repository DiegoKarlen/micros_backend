/** Hora actual. Los services la reciben por parámetro para poder probar vencimientos sin esperar. */
export type Clock = () => Date;

export const systemClock: Clock = () => new Date();
