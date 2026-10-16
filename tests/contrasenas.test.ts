import { hashearContrasena, verificarContrasena } from '../src/utils/contrasenas';

describe('contrasenas', () => {
  it('verifica la contraseña correcta y rechaza otra', async () => {
    const guardada = await hashearContrasena('secreta123');

    expect(guardada.startsWith('scrypt$')).toBe(true);
    await expect(verificarContrasena('secreta123', guardada)).resolves.toBe(true);
    await expect(verificarContrasena('otra', guardada)).resolves.toBe(false);
  });
});
