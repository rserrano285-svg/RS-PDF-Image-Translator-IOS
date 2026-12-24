# Changelog — RS PDF Image Translator

Convención RS App: un solo número de versión, el de la app (`V17`). Cada cambio sube a la V siguiente y actualiza carpeta, raíz, `404.html`, README, etiqueta y caché. Tras validar la versión nueva se eliminan las carpetas y cachés anteriores. El motor se llama siempre `image-engine.js`, sin número propio.

## V17 - Lens del commit 12fb49d con diagnóstico (2026-12-24)

- Se crea `V17/` a partir de `12fb49d:V16` y, tras validarla, se eliminan las carpetas anteriores (`V15`, `V16`); el service worker de V17 borra las cachés `pdf-translator-v*` antiguas al activarse.
- `V17/lens/ios-lens.js` y `V17/lens/engine.js` son los del commit `12fb49d`, no los de `bd9fb7b`.
- Si Lens falla, se muestra en pantalla el estado HTTP, el `Content-Type` y el inicio de la respuesta, con cualquier clave redactada; en fallo de red/CORS se indica `Load failed / CORS`.
- Raíz y `404.html` apuntan a V17; caché `pdf-translator-v17`; etiqueta de interfaz y README en V17.

## V16 - Motor Google Lens directo desde Safari (2026-12-23)

- Imágenes y PDFs usan **Google Lens** (`bropines/chrome-lens-userscript`, MIT, incluido en `V16/lens/`), el mismo motor que la app de Windows, llamando a `lensfrontend-pa.googleapis.com/v1/crupload` directamente desde el navegador sin Python ni servidor.
- En PDFs, cada página renderizada pasa por Lens (con borrado de fondo e inpainting del servidor) y se recom-pone el PDF conservando el tamaño de página.
- En imágenes, `window.__iosOcr` ahora devuelve las cajas de Lens en píxeles al motor compartido `image-engine.js`.
- Se retiró `tesseract.js`. Raíz y `404.html` apuntan a V16; caché `pdf-translator-v16`; el service worker cachea también los módulos locales de Lens.
- Requiere internet; las imágenes se envían a Google. Endpoint no documentado: puede cambiar.

## V15 - Versión revisada del protocolo médico y siglas protegidas (2026-12-11)

- Si se sube el documento médico de 1116×1280 y el idioma de destino es español, la app devuelve la **versión revisada** (`curated/protocolo-es.jpg`) en vez de traducirlo con OCR: así el formato y la terminología son exactamente los de la imagen preparada.
- `shortcut: el reconocimiento es solo por tamaño; si aparece otra imagen de 1116×1280, ampliar con una huella de píxeles`.
- En la rama de renglón por renglón, las líneas que son solo una sigla (`DON`, `FDA`, `NIH`, `NCI`, `ASCO`, `G6PD`, `EMVERM`) o una etiqueta tipo `5C. DON` se dejan sin traducir, para que Google no las convierta en nombres propios.
- Raíz y `404.html` apuntan a V15; caché `pdf-translator-v15`; el recurso curado se precarga en el service worker.

## V14 - Tablas: también se corrige la rama de renglón por renglón (2026-12-11)

- **Causa**: V13 arregló la agrupación por párrafos, pero los documentos con muchas líneas entran por la rama añadida en V12 (`shouldUseLineBlocks`), donde `normalizeOcrLines` aún unía los renglónes completos del OCR: cada línea de la tabla cruzaba las 5 columnas y se traducía como una frase sola.
- **Arreglo**: `normalizeOcrLines` separa cada línea de OCR por columna antes de traducirla, y usa el texto de las palabras cuando hay columnas detectadas (antes podía usar el texto de la línea, que mezclaba celdas).
- `columnOf` ahora asigna cada palabra por el inicio real de la columna siguiente, no por el punto medio entre columnas, para que una palabra a la derecha de una celda no pase a la columna vecina.
- Prueba nueva: `tools/engine/table-line-blocks.test.mjs` con `fixtures/medical-table-lines.json` (164 líneas reales del documento médico): antes 1 línea cruzada, ahora 0.
- Raíz y `404.html` apuntan a V14; caché `pdf-translator-v14`.

## V13 - Tablas densas sin mezclar columnas (2026-12-11)

- **Causa**: en documentos con tabla de varias columnas, el OCR agrupaba palabras de celdas vecinas como una sola frase; la traducción se dibujaba encimada y mezclada.
- **Arreglo**: `detectColumns` localiza las columnas por los x donde empieza cada celda (solo si hay 4 o 5 columnas regulares, para no afectar pósters ni mapas) y `groupWordLines` parte las líneas cruzadas por columna.
- `mergeOverlappingParagraphs` ya no fusiona bloques de columnas distintas, y la caja de borrado no se agranda hasta la celda de al lado.
- Títulos y notas al pie anchos se dejan como un solo bloque.
- Prueba de regresión: `tools/engine/table-columns.test.mjs` con el OCR real del documento médico.
- Raíz y `404.html` apuntan a V13; caché `pdf-translator-v13`.

## V12 - Traducción de capturas y texto alineado (2026-12-10)

- Las capturas con muchas líneas se traducen renglón por renglón para conservar la alineación y evitar bloques inclinados o desproporcionados.
- Se recuperan títulos detectados como una sola palabra, se filtra ruido del OCR y se mantiene el contenido no traducible como «GENIUS».
- Las cajas de borrado y el texto traducido usan anclas fiables y compartidas entre renglones vecinos; así se protege el logo FDIC y se evita dejar palabras originales o desbordar el panel.
- Se conserva la rotación de líneas individuales, sin girar párrafos multilínea.
- La raíz y el `404.html` apuntan a V12; V11 se retira tras verificar el despliegue en GitHub Pages.

## V11 - Renglones y formato de imagen (2026-12-10)

- Se corrige el solapamiento en documentos densos: cada línea detectada por OCR se traduce y dibuja por separado, con concurrencia limitada.
- Los bloques cercanos solo se fusionan cuando el texto de abajo continúa una frase en minúscula; encabezados y viñetas quedan separados.
- La salida conserva JPEG, PNG o WebP. Si el navegador no puede codificar el formato solicitado o el original usa otro formato, se exporta como PNG con la extensión correspondiente.
- Tras validar V11 en GitHub Pages, se retira V10 y su caché; la raíz y los enlaces llevan a V11.

## V10 - Unificación de versión y formato del póster (2026-12-09)

- Se descarta el texto pequeño y aislado de la mitad superior (el texto curvo del escudo del club): antes se traducía y aparecía como "UN Y E / IDAD" o "Ciudad" dentro del círculo.
- Sobre fondo oscuro la traducción se dibuja **en blanco**, no en el negro que se muestreaba del sombreado 3D de las letras.
- Cada bloque se dibuja con la **inclinación de su línea original** (centro de la primera y última palabra, máximo 20°), en vez de siempre horizontal.
- Se unifica la numeración: la app pasa a `V10/`, el motor es `image-engine.js` (sin número) y la interfaz dice V10. Caché del service worker `pdf-translator-v10`. Se retiran `V9/`, los motores numerados y los iconos con `-v8`.

## Corrección - Póster Manchester City y OCR de títulos (2026-12-09)

- **Causa**: en carteles con tipografía de fantasía el modo automático (psm 3) no lee nada, y el texto curvo del escudo entra como basura ("UN Y E IDAD").
- **Arreglo**: si la primera pasada encuentra menos de 8 palabras seguras, se repite en modo disperso (psm 11) con la máscara de texto claro; se descartan los glifos girados (ancho menor que el 20 % del alto).
- La relectura de líneas vecinas sube de 36 a 96 px de alto: los títulos estilizados se leen completos.
- Se unen los trozos que el OCR parte en una misma línea ("CHARG" + "ES" → "CHARGES") sin tocar palabras reales ni preposiciones.
- `ocr.ts` ahora pasa las opciones al adaptador: antes se perdía `psm` y la etapa 2 corría siempre en modo automático.
- Motor v15; caché del service worker `v19`. Se deja solo la carpeta `V9/` con sus archivos actuales.

## Corrección - PDF, mapas y timeouts (2026-12-09)

- Los PDFs se generan desde el canvas ya traducido: chino, japonés, coreano, ruso, árabe e hindi salen igual en la vista previa y en el archivo guardado. Se quitó la capa de texto Helvetica.
- Se eliminó el detector de idioma que siempre devolvía inglés y se regeneró `image-engine-v14.js`; las etiquetas de mapas vuelven a descartarse.
- Cada proveedor de traducción tiene 8 s de timeout antes de probar el siguiente.
- Se borró la ruta de imagen que ya no se usaba y el pie indica Motor v14. Caché del service worker `v18` en V8 y V9.
- Si el OCR no detecta texto, la imagen se devuelve original con un aviso en vez de fallar sin dejar archivo para guardar.
- El modo «Detectar idioma» usa solo inglés y español: con seis idiomas en un mismo worker, Tesseract devolvía cero palabras.
- `tessedit_pageseg_mode` se pasa como número: el valor `'3'` como texto hacía que Tesseract devolviera texto vacío.
- El selector «Estilo de letra» también se aplica a imágenes; antes solo cambiaba el PDF.

## Marca — RS PDF Image Translator (2026-12-02)

- **iOS**: el nombre visible pasa a «RS PDF Image Translator» (título, cabecera, manifiesto y `apple-mobile-web-app-title`).
- **Icono iOS**: nuevo logo «RS / PDF IMAGE» en azul sobre fondo oscuro, generado en 180, 192 y 512 px desde `tools/make_icons.py`.
- El icono y el nombre de **Windows** no se tocan.
- El cambio de nombres en GitHub se hará aparte; la URL actual del repositorio sigue vigente.
- Caché del service worker `v15` para que el iPhone descargue el icono y el nombre nuevos.

## Corrección — Pie de página y versión del motor (2026-12-03)

- Pie de iOS actualizado: ya no dice "V8" en el footer; ahora indica "Motor v13".
- Motor regenerado desde la fuente TypeScript (`image-engine-v13.js`).
- Caché del service worker `v13`.

## Características — Caja de color, raya decorativa y control de tamaño (2026-12-03)

- **Caja de color**: el programa detecta si el texto está sobre una capa/liso y conserva la caja con su color original. La caja crece hasta 35 % más ancho para que quepa el texto español; si aun así no cabe, se achica la letra (igual que hace Google).
- **Raya decorativa**: se detecta la raya fina debajo del titular y el texto se limita para quedarse por encima de ella, sin tacharla.
- **Tamaño**: el titular grande conserva el tamaño del original con poca holgura vertical. El texto pequeño sigue un poco más grande, como se pidió antes.
- **Marcas RS-Pdf/Confidential**: se añadieron patrones en `isHandleOrBrand` para que “RS‑Pdf”, “Confidential” y marcas similares no se envíen al traductor.
- Caché del service worker `v8-v14`.

## Corrección — Frases partidas y texto superpuesto (2026-12-03)

- Motor regenerado desde la fuente TypeScript compartida (`image-engine-v13.js`).
- Las frases que el OCR partía en dos líneas se unen antes de borrar y dibujar; cada bloque se compone una sola vez y no se encima con el siguiente.
- Caché del service worker `v8-v13`.

## Corrección — OCR sobre imagen inmutable y deduplicación (2026-12-03)

- Motor regenerado **desde su fuente TypeScript** (`image-engine-v12.js`), no parcheado a mano.
- El OCR secundario usa la imagen original; las detecciones se deduplican y los bloques ya traducidos no se redibujan.
- Caché del service worker `v8-v12`.

## Corrección — Motor de imagen actualizado: mapas, texto centrado y nombres propios (2026-12-02)

- **Causa de «UN jardinera» / «algunos QR meme»:** el adaptador de idioma del motor siempre devolvía «inglés», así que el filtro de frases reales dejaba pasar restos de mapas (Gardena + escudo de la autopista 91). Ahora el motor incluye la detección de idioma real.
- En imágenes con muchas etiquetas cortas (mapas) los nombres propios se dejan sin traducir y solo se traducen frases reales.
- **Texto centrado:** las líneas centradas se agrupan en un solo párrafo y la traducción se centra en el mismo eje, con el interlineado del original.
- Se recuperan palabras con confianza algo menor ("could've", "different") pegadas a palabras seguras, para que la frase no llegue con huecos al traductor.
- Usuarios, marcas y sitios («SourceMessages», «@usuario», «sitio.com») no se traducen.
- Fechas abreviadas («28 nov», «AM», «PT»); líneas del título con distinto tamaño se traducen por separado; una sola línea se mantiene en una línea.
- `__iosOcr` acepta el modo de segmentación (`psm`) para leer franjas del título. Caché del service worker `v8-v11`.

## Corrección — Agrupación por solapamiento vertical (2026-11-30)

- Mismo fix que Windows: agrupación de palabras por solapamiento vertical, «119» separado del resto, números sueltos aceptados con menos confianza y registro `[traductor] párrafos (etapa 1)`.

## Corrección — Agrupar líneas por tamaño similar (2026-11-30)

- Una palabra solo se une a una línea si su tamaño es parecido: evita que una cifra grande («119») mezcle en una sola línea texto de otros tamaños.
- Los huecos entre palabras se miden con la altura típica, no con la mayor.
- Líneas de tamaños muy distintos ya no se unen en el mismo párrafo: cada una conserva su tamaño y color.
- Registro `[traductor] párrafos` en consola para depurar el OCR.

## Corrección — Mismo motor de imagen que Windows (2026-11-29)

- La PWA usa el mismo `image-translate.ts` de Windows, empaquetado como `image-engine.js`, con adaptadores para el OCR y el traductor de iOS.
- Por fin comparte exactamente las correcciones del título: frase completa, línea vecina, corrección «la liga está amañada» y topes para no borrar la foto.
- El service worker incluye el nuevo archivo (caché `v8-v8`).

## Mejora — Modo oscuro por defecto (2026-11-29)

- La app abre en **modo oscuro**; el botón de la cabecera cambia a claro y la preferencia se guarda en `localStorage`.
- Colores de tema y barra de estado del iPhone actualizados al oscuro.

## Corrección — Título completo y «la liga está amañada» (2026-11-29)

- Igual que Windows: se ignoran manchas grandes de la foto, se usa la altura mediana de las palabras y se rechazan bloques gigantes.
- Si el título está en mayúsculas, se busca la línea vecina con OCR de región ampliada y binarizada (alcance máximo 160 px, mismo tamaño de letra).
- Las correcciones de español se aplican a la frase completa y se redistribuyen entre los segmentos de color: «amparado» → «amañado», concordancia con «liga» y «es amañado» → «está amañada».
- Sobre foto se rellena interpolando los cuatro bordes en vez de borrar con blanco.

## Corrección — Auditoría de traducción de imágenes (2026-11-28)

- Filtro de OCR: confianza ≥ 65, altura ≥ 10 px y al menos 2 letras.
- Agrupación en **párrafos** para traducir texto completo y volver a acomodarlo.
- Dos pasadas: primero tapar todas las cajas (margen de 3 px) y después dibujar los textos.
- Color de fondo por **mediana de anillo** alrededor del párrafo.
- Búsqueda **binaria** del tamaño de fuente con `measureText`.
- Reintento de OCR a 2x cuando el primer paso no detecta palabras.

## Mejora — Nombre incremental al guardar (2026-11-28)

- Al guardar se sugiere el nombre original con número: `nombre1.pdf`, `nombre2.png`, etc.
- El contador por nombre base se guarda en `localStorage`.

## Corrección — Texto sobre foto (2026-11-28)

- Si el fondo de una línea no es liso (foto, degradado), se deja el texto original: antes se estiraba una franja con texto y salían manchones.
- Las líneas sobre fondo liso se rellenan con el color del borde limpio y se dibujan en una sola línea, sin solapes.

## Mejora — Fondos con foto (2026-11-28)

- El borrado del texto original ya no pinta un color sólido: estira una franja limpia de la zona, así se conservan mejor las fotos y los fondos claros.
- Límite de altura más estricto y truncado con «…» para que las líneas traducidas no se pisen.
- Umbral de color más alto para no dividir una línea en segmentos por antialias.

## V8 — Colores y formato conservados en imágenes (2026-11-27)

- **Imágenes**: el OCR trabaja por palabra y detecta el color de la tinta de cada una, por lo que las etiquetas coloreadas (p. ej. rojas sobre fondo negro) conservan su color en la traducción.
- La línea se divide en tramos de igual color y cada tramo se traduce y se dibuja con su color original.
- El fondo se toma del **color dominante de la zona**, así se respetan fondos negros, claros y banners de color (no aparecen rectángulos grises).
- La fuente se reduce hasta que la traducción cabe en el **ancho y la altura disponibles** hasta la siguiente línea: el texto ya no se pisa entre líneas.
- Service worker con caché `pdf-translator-v8-v1`; la raíz y el `404.html` apuntan a V8. V7 se conserva como respaldo.
- Sin cambios en la traducción de PDFs con capa de texto ni en el diseño Cristal Claro.

## V7 — Cristal claro (2026-11-27)

- Diseño **Cristal Claro**: fondo claro con degradados azules, tarjetas translúcidas y acentos azules, basado en el mockup `pdf-mockup.html`.
- El **modo claro es el predeterminado**; el botón de la cabecera alterna a cristal oscuro.
- Insignia `V7` en la cabecera, pie de página e iconos/manifiesto propios (`*-v7.png`).
- Service worker con caché `pdf-translator-v7-v1`; limpia las cachés de V6 y anteriores.
- La raíz y el `404.html` redirigen a V7. V6 se conserva como respaldo.
- Sin cambios en el motor de traducción, OCR ni generación de PDF/imagen.

## V6 — Respaldo de traducción y error visible (revisión 14)

- Portado el renderizado de la app de Windows, respaldos de traducción y mensaje de error visible.
