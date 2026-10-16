import {
  MAXIMO_POR_EMAIL,
  VENTANA_MS,
  limpiarFallosLogin,
  permitirRecuperacion,
  registrarFalloLogin,
  registrarRecuperacion,
  reiniciarIntentos,
  verificarLogin,
} from '../src/utils/intentosAcceso';

describe('bloqueo por intentos', () => {
  beforeEach(() => reiniciarIntentos());

  it(`bloquea el email después de ${MAXIMO_POR_EMAIL} fallos y lo libera al terminar la ventana`, () => {
    const ahora = 1_000_000;
    for (let i = 0; i < MAXIMO_POR_EMAIL - 1; i++) registrarFalloLogin('a@b.com', '1.1.1.1', ahora);
    expect(verificarLogin('a@b.com', '1.1.1.1', ahora).bloqueado).toBe(false);

    registrarFalloLogin('a@b.com', '1.1.1.1', ahora);
    const bloqueo = verificarLogin('a@b.com', '2.2.2.2', ahora);
    expect(bloqueo.bloqueado).toBe(true);
    expect(bloqueo.segundosRestantes).toBe(VENTANA_MS / 1000);

    expect(verificarLogin('a@b.com', '1.1.1.1', ahora + VENTANA_MS + 1).bloqueado).toBe(false);
  });

  it('un login correcto limpia los fallos del email', () => {
    for (let i = 0; i < MAXIMO_POR_EMAIL - 1; i++) registrarFalloLogin('a@b.com', '1.1.1.1');
    limpiarFallosLogin('a@b.com');
    registrarFalloLogin('a@b.com', '1.1.1.1');
    expect(verificarLogin('a@b.com', '1.1.1.1').bloqueado).toBe(false);
  });

  it('limita los pedidos de recuperación por email', () => {
    for (let i = 0; i < 3; i++) {
      expect(permitirRecuperacion('a@b.com', '1.1.1.1')).toBe(true);
      registrarRecuperacion('a@b.com', '1.1.1.1');
    }
    expect(permitirRecuperacion('a@b.com', '1.1.1.1')).toBe(false);
    expect(permitirRecuperacion('otro@b.com', '3.3.3.3')).toBe(true);
  });
});
