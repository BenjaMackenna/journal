# Journal

Diario personal para iPad y Apple Pencil. Web app instalable, sin servidor, cuentas, analítica ni dependencias. Fase 0 (prototipo).

## Instalar en el iPad
1. Abre la dirección publicada en Safari.
2. Compartir → **Agregar a inicio**.
3. Escribe siempre desde ese ícono: Safari y la app instalada pueden guardar datos por separado.

## Prueba manual en iPad (con textos ficticios)
- [ ] De abrir la app a escribir: máximo dos toques.
- [ ] El trazo sigue al lápiz sin retraso molesto, también al escribir rápido y en letra chica.
- [ ] Apoyar la mano no dibuja ni mueve la página.
- [ ] El dedo desplaza; el lápiz nunca desplaza.
- [ ] La presión cambia el grosor de la pluma; inclinar ensancha el lápiz.
- [ ] No aparece la lupa ni se selecciona texto al escribir.
- [ ] Deshacer, rehacer, borrador, giro de pantalla y 10 páginas seguidas.
- [ ] Cerrar la app a la fuerza justo después de escribir: el trazo sigue ahí.
- [ ] Modo avión: abrir, escribir, cerrar y volver a abrir.
- [ ] Ajustes → respaldo: guardar en Archivos y restaurar.

En iPhone: teclado y «Dibujar con dedo». En Mac: teclado y mouse.

## Desarrollo
```sh
npm test             # unitarias (Node 22+)
npm run test:e2e     # navegador; requiere Playwright con Chromium disponible
npm run version-sw   # OBLIGATORIO tras cambiar archivos de la app: publica la nueva versión
```
Para ejecutarla: cualquier servidor estático en esta carpeta, con `localhost` o HTTPS.

## Arquitectura
| Archivo | Responsabilidad |
|---|---|
| `src/repository.js` | Única puerta a IndexedDB; guardado atómico y migraciones |
| `src/ink.js` | Lápiz, dedo, dibujo y borrador |
| `src/editor.js` | Bloques, herramientas, deshacer |
| `src/autosave.js` | Guardado con debounce y reintento |
| `src/backup.js` | Respaldo con versión y SHA-256 |
| `src/dates.js` | Fechas civiles y zona horaria |
| `src/app.js` | Navegación, Hoy, Diario y Ajustes |
| `sw.js` | Uso sin conexión |

**Datos:** `entries`, `blocks` (texto o dibujo), `drawings` y `settings`. La fecha de una entrada es civil (`2026-12-31`) y no cambia con la zona horaria. Cada punto de un trazo guarda `x, y, presión, altitud, azimut, ms` en una página de 1000 × 1400, lo que permitiría convertirlo a PencilKit.

## Limitaciones
- Probada en Chromium con lápiz simulado; falta validar en Safari y iPad real.
- Los datos viven solo en el dispositivo y no se sincronizan. El respaldo **no está cifrado**.
- Sin búsqueda dentro de lo manuscrito.
- Editar la misma entrada en dos ventanas a la vez puede perder cambios.

## Pendiente
Exportación PDF, respaldo ZIP, archivar, fotos, plantillas guiadas, revisiones, modo oscuro y recordatorios.
