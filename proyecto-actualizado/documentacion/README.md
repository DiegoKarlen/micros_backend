# Documentación del proyecto actualizado

Este es el set de documentos finales para rehacer MICROS desde cero, validado por Diego el 07/12/2026.

1. **1 · Visión y alcance.docx**: qué es el producto, para quién es y qué entra en la versión 1.
2. **2 · Glosario y modelo de conceptos.docx**: qué significa cada palabra que usamos en el proyecto.
3. **3 · Listado unificado de funcionalidades.docx**: todas las funcionalidades, con su ID, estado y versión.
4. **4 · Flujos y pantallas clave.docx**: cómo usa la app cada persona y cuáles son las pantallas clave.
5. **5 · Reglas de negocio y decisiones.docx**: las reglas de negocio, las decisiones tomadas y los parámetros configurables.
6. **6 · Especificación de requerimientos.docx**: los requerimientos con sus criterios de aceptación y los requerimientos no funcionales, para el desarrollo.

## Estructura técnica (antes de programar)

Salen de los 6 documentos y definen cómo se va a construir, sin código todavía:

7. **7 · Modelo de datos.md** y **7 · Modelo de datos.docx**: modelo de datos: las 43 tablas, sus campos y relaciones, con el MER general y uno por área (Mermaid).
8. **8 · Diseño de la API.md** y **8 · Diseño de la API.docx**: diseño de la API: 19 módulos ordenados por recurso, con sus controladores, servicios y endpoints, tiempo real y tareas programadas. El `.md` es el que manda: el Word se regenera desde él en un PR aparte (`node scripts/word-from-markdown.mjs`, desde `codigo/`) y puede quedar atrasado.

## Bocetos

La carpeta **bocetos/** tiene las 98 pantallas del artefacto «MICROS · Diseño de pantallas y flujos», como imagen y como HTML navegable. Su `README.md` las ordena por persona. Si un boceto y un documento no coinciden, gana el documento.

## Antecedentes

La carpeta **antecedentes/** guarda los documentos de trabajo que se usaron para llegar a los finales: el alcance inicial, los listados y flujos previos, la comparación VEC vs MICROS y la comparación con el listado de Fernando y sus decisiones. Quedan como referencia; los que valen son los 8 documentos de arriba.
