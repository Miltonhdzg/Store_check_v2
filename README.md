# Store Check v2

Aplicación móvil-first para registro de productos y captura de precios usando Google Sheets como base de datos a través de Google Apps Script.

## Estructura

- `index.html`: interfaz principal optimizada para smartphone.
- `styles.css`: estilos responsivos y controles grandes.
- `app.js`: lógica de UI, escáner, validaciones, caché local y consumo de API.
- `sw.js`: caché básica del app shell para uso con conectividad limitada.
- `manifest.json`: configuración PWA.
- `gas/Code.gs`: backend para Google Apps Script.

## Hojas requeridas en Google Sheets

Crea un spreadsheet con estas hojas y encabezados exactos:

### Hoja `products`

| timestamp | barcode | product_name |
|---|---|---|

### Hoja `prices`

| timestamp | barcode | product_name | price | cadena | estado | tienda |
|---|---|---|---|---|---|---|

### Hoja `locations`

| cadena | estado | tienda |
|---|---|---|

## Configuración de Google Apps Script

1. Abre [script.google.com](https://script.google.com/) y crea un proyecto.
2. Copia el contenido de [`gas/Code.gs`](/Users/miltonhdz/Documents/Codigos/Store_Check_v2/gas/Code.gs) en el archivo principal del proyecto.
3. Reemplaza `PASTE_SPREADSHEET_ID_HERE` por el ID de tu Google Sheet.
4. En `Deploy > New deployment`, selecciona `Web app`.
5. Ejecuta como: `Me`.
6. Acceso: `Anyone with the link`.
7. Despliega y copia la URL del Web App.

## Configuración del frontend

1. Abre [`app.js`](/Users/miltonhdz/Documents/Codigos/Store_Check_v2/app.js).
2. Reemplaza `PASTE_YOUR_APPS_SCRIPT_WEBAPP_URL_HERE` por la URL del Web App desplegado.
3. Sirve la carpeta con un servidor estático local o súbela a tu hosting.

Ejemplo rápido con Python:

```bash
python3 -m http.server 8080
```

Luego abre `http://localhost:8080` desde tu teléfono o un navegador de prueba.

## API expuesta por Apps Script

### `GET ?action=getLocations`

Devuelve catálogo de ubicaciones:

```json
{
  "success": true,
  "locations": [
    {
      "cadena": "Cadena A",
      "estado": "Nuevo Leon",
      "tienda": "Sucursal 01"
    }
  ]
}
```

### `GET ?action=getProduct&barcode=7501234567890`

Busca un producto por código:

```json
{
  "success": true,
  "found": true,
  "product": {
    "barcode": "7501234567890",
    "name": "Producto demo"
  }
}
```

### `POST action=registerProduct`

Parámetros:

- `barcode`
- `productName`

### `POST action=savePrice`

Parámetros:

- `barcode`
- `productName`
- `price`
- `cadena`
- `estado`
- `tienda`

### `POST action=savePricesBatch`

Parámetro:

- `payload`

Ejemplo:

```json
{
  "location": {
    "cadena": "Cadena A",
    "estado": "Nuevo Leon",
    "tienda": "Sucursal 01"
  },
  "items": [
    {
      "barcode": "7501234567890",
      "productName": "Producto demo",
      "price": "18.50"
    }
  ]
}
```

## Consideraciones de operación

- El catálogo de ubicaciones se guarda en caché local durante 6 horas para reducir llamadas.
- La captura de precios funciona por lote: la ubicación se fija una vez y luego se agregan varios productos a una lista temporal.
- El borrador de captura se guarda localmente en el dispositivo para no perder avance.
- Si la red falla, la app permite seguir revisando el lote pero el envío final requiere conexión.
- El escáner usa `BarcodeDetector` cuando está disponible y `html5-qrcode` como respaldo.
- El service worker deja disponible la interfaz incluso si la conexión es lenta o intermitente.
