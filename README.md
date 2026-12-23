# RS PDF Image Translator

PWA independiente para **iPhone** que traduce **PDFs e imágenes conservando el formato original**. Todo se procesa en el navegador del teléfono: el archivo no se sube a ningún servidor.

Es una aplicación **separada** de `RS Video Translator iOS` (video) y de `RS-PDF-Image-Translator-Windows` (escritorio).

## Qué hace

- **PDF**: renderiza cada página con `pdf.js` y la traduce con **Google Lens** (mismo motor que la app de Windows), sin servidor intermedio; recom-pone el PDF con `pdf-lib` conservando el tamaño original.
- **Imágenes**: reconoce y traduce el texto con **Google Lens**, dibujando la traducción sobre el original (con el fondo limpiado por Lens), manteniendo JPEG, PNG o WebP; otros formatos se guardan como PNG.
- En documentos densos, conserva los renglones y las viñetas para evitar que el texto traducido se encime.
- 16 idiomas de destino, tema claro/oscuro, vista previa antes de guardar y límite de 20 páginas pensado para iPhone.

## Uso

Abre la PWA (en HTTPS, o por HTTP en la misma Wi‑Fi), elige un PDF o imagen, selecciona el idioma y pulsa **Traducir**. Después pulsa **Compartir / Guardar**: en iPhone elige *Guardar imagen* en Fotos para imágenes, o *Guardar en Archivos* para PDFs (iOS no permite guardar PDFs en Fotos). No se escribe nada en la carpeta del proyecto.

## Limitaciones

- En Safari los PDFs largos y el OCR consumen memoria: el límite es 20 páginas y conviene usar archivos pequeños.
- La traducción usa el endpoint de Google Lens (el mismo que Chrome y la app de Windows); requiere conexión y **envía las imágenes a Google**.
- No hay servidor ni cuentas: el navegador habla directamente con Lens, no se guarda nada en la nube propia.

## Versión y acceso

Versión actual: **V16** (ver [CHANGELOG.md](CHANGELOG.md) y las notas de la versión en el repositorio) - https://rserrano285-svg.github.io/RS-PDF-Image-Translator-IOS/V16/

Convención RS App: hay **un solo número de versión**, el de la app (`V16`). Al cambiar algo se sube a la V siguiente (`V16`, `V17`…): se crea la carpeta de versión, se actualizan la raíz, el `404.html`, el `README.md`, el `CHANGELOG.md`, la etiqueta de la interfaz y el caché del service worker. Después de validar la versión nueva, se eliminan las carpetas anteriores y sus cachés. El motor siempre se llama `image-engine.js`, sin número propio; dentro de cada carpeta los iconos y los archivos tampoco llevan número.

Los cambios de cada versión están en [CHANGELOG.md](CHANGELOG.md).

## Apoyo

Gratuita y de código abierto. Si te sirve: [PayPal (rene285serrano)](https://paypal.me/rene285serrano).

Repositorio: https://github.com/rserrano285-svg/RS-PDF-Image-Translator-IOS
