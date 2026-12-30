# Control de Facturación de Farmacia

Herramienta de apoyo para controlar recetas y armar planillas de débitos y cierre. No es un sistema oficial.

## Archivos

- `index.html`, `app.js`: la aplicación.
- `local/`: lo que hace falta para usar el Escáner fuera de claude.ai. Todo corre en el navegador: las fotos y los datos no salen del equipo.
  - `entorno.js`: responde los pedidos que la aplicación le hace a claude.ai (lectura y descarga). Para cambiar el lector alcanza con entregar el mismo JSON.
  - `almacen.js` y `../sw.js`: guardado en el navegador (IndexedDB) con la misma forma que en claude.ai; el service worker entrega las fotos guardadas.
  - `codigos.js`: códigos de barras. Un troquel se acepta solo si coinciden dos lecturas; si no, queda como dudoso.
  - `revision.js`, `ocr-worker.js`: texto de las fotos y revisión. Nada pasa a la planilla sin que una persona marque que lo comparó con el papel.
- `plantilla.json`: planilla en blanco con las celdas que usa la descarga. Se genera con `plataforma/demo/plantilla.mjs`, que también acepta la planilla original.
- `vendor/paddleocr/`: PaddleOCR 0.4.2 con modelos PP-OCRv6 small y ONNX Runtime 1.31.1 (Apache 2.0 y MIT). Son unos 70 MB que se bajan la primera vez.
- `ean-troquel.json`: equivalencia entre el código de barras del envase y el Nº de troquel, porque el vademécum solo trae el troquel. Los códigos nuevos se cargan desde el Escáner y quedan en ese navegador; para compartirlos hay que sumarlos a este archivo.
- `vendor/zxing-wasm/`: lector de códigos, versión 3.1.9 sin modificar (licencia MIT).
- `vademecum/`: vademécum publicado en https://prestadores.iosfa.gob.ar/vademecum (de https://osfa.gob.ar/vademecum, actualizado al 27/10/2026; los códigos que empiezan con 99000 son internos, para productos sin troquel en ese listado).

## Funcionamiento

La aplicación corre como artefacto de claude.ai: la lectura de fotos, el guardado y las descargas dependen de ese entorno. Abierta desde GitHub Pages u otro servidor lee las fotos con OCR, pide revisar los datos, muestra qué se debitaría y qué falta controlar, y guarda y descarga las planillas. Todo queda en ese navegador, sin contraseña ni copia en otro lado: usarla solo en equipos de confianza. Las fotos se borran a las 24 horas, al abrir la página. Si se recarga con Ctrl+Mayús+R no se ve lo guardado hasta recargar normalmente. Conviene Chrome o Edge en una computadora con placa de video compatible (WebGPU): sin ella cada foto tarda más de 10 segundos.

El padrón de farmacias no se incluye en este repositorio. No subir recetas, fotos, padrones ni datos de afiliados.
