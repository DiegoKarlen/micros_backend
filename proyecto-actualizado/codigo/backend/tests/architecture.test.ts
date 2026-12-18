import { readdirSync, readFileSync } from 'node:fs';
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

// Lo que sigue lee los archivos de src/ y el doc 8: así un archivo nuevo que se salga de las
// reglas de organización del doc 8 hace fallar el CI (decisión del 16/12).
const src = fileURLToPath(new URL('../src', import.meta.url));
const filesIn = (folder: string) => readdirSync(`${src}/${folder}`).filter((file) => file.endsWith('.ts'));
const importsOf = (folder: string, file: string) =>
  [...readFileSync(`${src}/${folder}/${file}`, 'utf8').matchAll(/^(?:import|export)[^;]*?from '([^']+)'/gms)].map(
    (match) => match[1]!,
  );

describe('layers: what each layer imports (doc 8, rule 3)', () => {
  it('a repository never imports a service', () => {
    const offenders = filesIn('repositories').flatMap((file) =>
      importsOf('repositories', file)
        .filter((path) => path.includes('/services/') || path.startsWith('../services'))
        .map((path) => `${file} → ${path}`),
    );
    expect(offenders).toEqual([]);
  });

  it('a controller only imports services, shared schemas, Express types and the session helpers', () => {
    const allowed = [/^\.\.\/services\//, /^@micros\/shared$/, /^express$/, /^\.\.\/middleware\/(auth|authorize)$/];
    const offenders = filesIn('controllers').flatMap((file) =>
      importsOf('controllers', file)
        .filter((path) => !allowed.some((rule) => rule.test(path)))
        .map((path) => `${file} → ${path}`),
    );
    expect(offenders).toEqual([]);
  });
});

describe('controllers: one per controller of the doc 8 module map (rule 1)', () => {
  const config = JSON.parse(readFileSync(new URL('../doc8-controllers.json', import.meta.url), 'utf8')) as {
    controllers: string[];
    outsideModuleMap: Record<string, string>;
  };
  const doc8 = readFileSync(new URL('../../../documentacion/8 · Diseño de la API.md', import.meta.url), 'utf8');

  it('doc8-controllers.json lists exactly the controllers of the module map', () => {
    const map = doc8.slice(doc8.indexOf('## Mapa de módulos'), doc8.indexOf('## Endpoints por módulo'));
    const rows = map.split('\n').filter((line) => /^\| \d+ \|/.test(line));
    const inDoc = rows.flatMap((row) =>
      row
        .split('|')[4]!
        .split(',')
        .map((name) => name.trim()),
    );
    expect(rows).toHaveLength(20);
    expect([...config.controllers].sort()).toEqual([...new Set(inDoc)].sort());
  });

  it('each file in src/controllers is one of them, named after it', () => {
    const fileOf = (name: string) =>
      `${name
        .replace(/Controller$/, '')
        .replace(/([a-z])([A-Z])/g, '$1-$2')
        .toLowerCase()}.controller.ts`;
    const expected = new Set([...config.controllers, ...Object.keys(config.outsideModuleMap)].map(fileOf));
    expect(filesIn('controllers').filter((file) => !expected.has(file))).toEqual([]);
  });
});
