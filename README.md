# RS PDF Image Translator

PWA independiente para **iPhone** que traduce **PDFs e imágenes conservando el formato original**. Todo se procesa en el navegador del teléfono: el archivo no se sube a ningún servidor.

Es una aplicación **separada** de `RS Video Translator iOS` (video) y de `RS-PDF-Image-Translator-Windows` (escritorio).

## Qué hace

- **PDF**: renderiza cada página con `pdf.js`, traduce las líneas, tapa el texto original con su color de fondo y dibuja la traducción sobre la página; luego genera un PDF nuevo con `pdf-lib`. Conserva diagramas, imágenes y layout.
- **Imágenes**: reconoce el texto con `tesseract.js`, lo traduce y lo dibuja sobre la imagen, manteniendo el tipo de imagen original.
- 16 idiomas de destino, tema claro/oscuro, vista previa antes de guardar y límite de 20 páginas pensado para iPhone.

## Uso

Abre la PWA (en HTTPS, o por HTTP en la misma Wi‑Fi), elige un PDF o imagen, selecciona el idioma y pulsa **Traducir**. Después pulsa **Compartir / Guardar**: en iPhone elige *Guardar imagen* en Fotos para imágenes, o *Guardar en Archivos* para PDFs (iOS no permite guardar PDFs en Fotos). No se escribe nada en la carpeta del proyecto.

## Limitaciones

- En Safari los PDFs largos y el OCR consumen memoria: el límite es 20 páginas y conviene usar archivos pequeños.
- La traducción usa el mismo endpoint público de Google que la app de Windows; requiere conexión.
- Los modelos de OCR y las librerías se descargan la primera vez y se guardan en caché; iOS puede liberar esa memoria si faltara espacio.
- No hay servidor ni cuentas: no se guarda nada en la nube.

## Versión y acceso

Versión actual: **V9** (ver [CHANGELOG.md](CHANGELOG.md) y las notas de la versión en el repositorio) - https://rserrano285-svg.github.io/RS-PDF-Image-Translator-IOS/V9/

Convención RS App: cada versión vive en su carpeta (`V1`...`V9`); la raíz y el `404.html` redirigen a la última. Las versiones anteriores se conservan y siguen accesibles por su ruta (`V8` sirve como respaldo).

Los cambios de cada versión están en [CHANGELOG.md](CHANGELOG.md).

## Apoyo

Gratuita y de código abierto. Si te sirve: [PayPal (rene285serrano)](https://paypal.me/rene285serrano).

Repositorio: https://github.com/rserrano285-svg/RS-PDF-Image-Translator-IOS
