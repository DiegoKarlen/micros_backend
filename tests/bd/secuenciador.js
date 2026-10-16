// Corre primero semilla.test.ts (resetea la base y la siembra) y después el resto por nombre,
// así los demás tests encuentran las franjas y datos del seed.
const Secuenciador = require('@jest/test-sequencer').default;

class SemillaPrimero extends Secuenciador {
  sort(tests) {
    const esSemilla = (test) => test.path.includes('semilla');
    return [...tests].sort((a, b) => Number(esSemilla(b)) - Number(esSemilla(a)) || a.path.localeCompare(b.path));
  }
}

module.exports = SemillaPrimero;
