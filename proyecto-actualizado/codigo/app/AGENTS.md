# app · Reglas propias

App del celular de MICROS 2.0: Expo (SDK 58) con React Native y TypeScript. Leé primero `../AGENTS.md`.

## Expo cambia mucho: no confíes en la memoria

Cada versión del SDK trae cambios que rompen. Antes de escribir código que use una API de Expo, EAS o React Native:

1. Fijate la versión mayor de `expo` en `package.json`.
2. Leé la documentación de esa versión: `https://docs.expo.dev/versions/v<mayor>.0.0/`.
3. Para lo demás, empezá por https://docs.expo.dev/llms.txt y seguí los links a la página que necesitás.

## Reglas

- **Las dependencias se agregan con `npx expo install <paquete>`**, nunca con `pnpm add`: así quedan alineadas con el SDK.
- **`android/` e `ios/` se generan** (prebuild). No se editan a mano ni se suben: lo nativo se configura en `app.json` y con config plugins.
- **Toda llamada a la API pasa por `src/api/`** y las respuestas se validan con `@micros/shared`.
- **El celular del conductor puede quedarse sin señal:** lo que manda va a una cola y se envía en lotes con un `clientId` por elemento, para que repetir un envío no duplique nada (V-07, V-13).
- **Los permisos (ubicación, avisos) se piden después de explicar para qué son**, nunca al abrir la app.
- **Secretos fuera del código:** solo variables `EXPO_PUBLIC_*` en `.env`, y nada secreto en ellas (quedan dentro de la app).
- **Tests con jest-expo y Testing Library**, al lado de cada archivo (`Screen.test.tsx`).

## Comandos

```bash
pnpm start           # Metro
pnpm test            # jest-expo
pnpm typecheck
npx expo-doctor      # revisa dependencias y configuración
```
