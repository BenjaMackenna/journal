# Journal

Diario personal para iPad y Apple Pencil. Web app instalable, sin servidor, cuentas, analítica ni dependencias. Fases 0 a 2 del plan original; la sincronización (fase 3) no está incluida.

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
- [ ] Plantilla guiada: responder con lápiz, cambiar una pregunta a teclado, dejar otras vacías.
- [ ] Foto desde la cámara y desde Fotos.
- [ ] PDF de una entrada y de un rango: guardar en Archivos y abrir.
- [ ] Tema oscuro: la tinta se lee bien.
- [ ] Recordatorio: el archivo se puede agregar a Calendario.
- [ ] VoiceOver y teclado externo en los controles.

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
| `src/backup.js` | Respaldo ZIP con manifiesto y SHA-256; también lee el JSON de la versión 1 |
| `src/dates.js` | Fechas civiles y zona horaria |
| `src/app.js` | Navegación, preferencias y actualización |
| `src/journal-views.js` | Hoy, Diario y Reflexiones |
| `src/settings-views.js` | Ajustes y edición de plantillas |
| `src/templates.js` | Plantillas de fábrica, áreas y preguntas de revisión |
| `src/pdf.js`, `src/zip.js` | Exportación, sin dependencias |
| `src/share.js` | Hoja de compartir y recordatorio `.ics` |
| `sw.js` | Uso sin conexión |

**Datos (esquema 2):** `entries`, `blocks` (texto, dibujo o foto), `drawings`, `photos`, `templates`, `reviews` y `settings`. La migración 1 → 2 solo agrega almacenes. La fecha de una entrada es civil (`2026-12-31`) y no cambia con la zona horaria. Cada punto de un trazo guarda `x, y, presión, altitud, azimut, ms` en una página de 1000 × 1400, lo que permitiría convertirlo a PencilKit.

**Texto libre** (`templateId: 'libre'`): hojas de 1408 de alto con `continuous: true`. Un trazo pertenece a la hoja donde empezó y sus puntos pueden salirse de ella; la vecina dibuja el resto.

## Limitaciones
- Probada en Chromium con lápiz simulado; falta validar en Safari y iPad real.
- Los datos viven solo en el dispositivo y no se sincronizan. El respaldo **no está cifrado**.
- La app no tiene bloqueo propio.
- El respaldo no incluye las preferencias (tema, letra, zona horaria).
- El texto del PDF no se puede seleccionar: cada página es una imagen.
- Sin búsqueda dentro de lo manuscrito; se busca por título, texto, etiquetas y descripción.
- Editar la misma entrada en dos ventanas a la vez puede perder cambios.

## Decisiones pendientes
- Sincronización entre dispositivos: requiere un servidor o nube, que este proyecto excluye por ahora.
- Bloqueo local, cifrado del respaldo y reconocimiento de escritura.
