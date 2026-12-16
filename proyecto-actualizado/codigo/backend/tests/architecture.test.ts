import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { beforeAll, describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../..', import.meta.url));
const source =
  "import { PrismaClient } from '../generated/prisma/client';\nexport const client: PrismaClient | null = null;\n";

// ESLint carga la configuración de todo el monorepo (typescript-eslint): la primera vez tarda
// varios segundos, más con los otros tests corriendo en paralelo. Se arma una sola vez.
let eslint: ESLint;

beforeAll(async () => {
  eslint = new ESLint({ cwd: root });
  await eslint.calculateConfigForFile(`${root}/backend/src/services/warm-up.ts`);
}, 60_000);

async function lint(filePath: string, code = source) {
  const [result] = await eslint.lintText(code, { filePath: `${root}/${filePath}` });
  return result!.messages.filter((message) => message.ruleId === 'no-restricted-imports');
}

describe('layers: Prisma only in repositories', { timeout: 30_000 }, () => {
  it('[RN-08] forbids importing the Prisma client from a service', async () => {
    expect(await lint('backend/src/services/vehicle.service.ts')).toHaveLength(1);
  });

  it('[RN-08] forbids importing the Prisma client from a controller', async () => {
    const code = "import { createPrismaClient } from '../db/client';\nexport const x = createPrismaClient;\n";
    expect(await lint('backend/src/controllers/vehicle.controller.ts', code)).toHaveLength(1);
  });

  it('allows it in a repository', async () => {
    expect(await lint('backend/src/repositories/vehicle.repository.ts')).toHaveLength(0);
  });
});
