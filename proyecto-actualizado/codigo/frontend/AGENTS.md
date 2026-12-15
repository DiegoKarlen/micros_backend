# frontend · Reglas propias

Panel web de MICROS 2.0: React 19, Vite y TypeScript. Leé primero `../AGENTS.md`.

## Reglas

- **Toda llamada a la API pasa por `src/api/`.** Las pantallas no usan `fetch` ni axios directo.
- **Las respuestas se validan con los esquemas de `@micros/shared`.** No se escriben tipos de la API a mano.
- **Textos en español y fuera de los componentes** (archivo de traducciones, cuando se sume i18n). Nombres técnicos en inglés.
- **Las pantallas siguen el doc 4** (flujos y pantallas clave). Una pantalla que no está ahí no se hace sin cambiar antes el documento.
- **El frontend no decide permisos:** puede ocultar lo que el rol no usa, pero el backend vuelve a controlar todo.
- **Tests con Vitest y Testing Library**, al lado de cada archivo (`Component.test.tsx`). Se busca por rol y texto visible (`getByRole`), como lo haría una persona.

## Comandos

```bash
pnpm dev         # servidor de Vite
pnpm test        # Vitest
pnpm typecheck
pnpm build
```
