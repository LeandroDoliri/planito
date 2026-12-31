# Planito

Editor de planos en vista superior: Vite + TypeScript + SVG, sin backend.

## Comandos

- `npm run dev`: servidor local en http://localhost:5173
- `npm test`: tests (Vitest)
- `npm run typecheck`: chequeo de tipos
- `npm run build`: tipos y build en `dist/`

Deploy: cada push a `main` publica en GitHub Pages (`.github/workflows/deploy.yml`); el build usa la base `/planito/`.

## Estructura

- `src/model/`: modelo y geometría. Funciones puras, sin DOM, con tests al lado (`*.test.ts`).
  - `types.ts` (datos y límites), `units.ts` (leer y escribir medidas), `geometry.ts` (cálculo básico), `walls.ts` (contorno y edición de paredes), `drawing.ts` (trazo en curso), `snapping.ts` (enganches), `rooms.ts` (ambientes), `openings.ts`, `furniture.ts`, `plan-file.ts` (formato y validación), `history.ts`.
- `src/ui/`: `app.ts` (estado y acciones, no dibuja), `canvas.ts` (dibuja el SVG a partir del estado), `panel.ts` (propiedades), `storage.ts`, `view.ts`, `dom.ts`.
- `src/main.ts`: arma la página y conecta mouse y teclado.

## Decisiones

- Medidas internas en milímetros. En la interfaz: centímetros en los campos, metros en el dibujo.
- Una pared guarda su **cara medida** (de `a` a `b`), no el eje. El grosor crece hacia un lado (`side`), por defecto hacia afuera del ambiente. Así lo que se escribe es lo que queda libre.
- Los ambientes no se guardan: son los huecos de la unión de todas las paredes (`computeLayout`, con `clipper2-ts`). Solo se guarda el nombre, anclado a un punto interior.
- Las paredes que se apoyan en otra no comparten nodo: el vínculo es por contacto (`touchesBody`), y `followers` decide qué acompaña a cada movimiento.
- Las aberturas guardan su distancia al extremo `a` de la pared.
- El plano es inmutable. Los cambios pasan por `App.apply`, que actualiza nombres, historial y guardado.
- Sin framework de interfaz: es una sola pantalla que se redibuja a partir del estado.
- Si cambia el formato guardado, subir `VERSION` en `plan-file.ts` y convertir los planos anteriores.

## Convenciones

- Nombres de código en inglés; interfaz, comentarios y documentación en español rioplatense.
- Regla nueva de geometría o de modelo: función pura en `src/model/` con su test.
- Los textos de la persona entran al DOM como texto (`h` y `s` en `dom.ts`), nunca con `innerHTML`.
- Entre más funciones y más simpleza de uso, gana la simpleza.
- No se trabaja sobre `main`: rama y PR.
