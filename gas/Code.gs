const SPREADSHEET_ID = 'PASTE_SPREADSHEET_ID_HERE';
const SHEETS = {
  PRODUCTS: 'products',
  PRICES: 'prices',
  LOCATIONS: 'locations',
};

function doGet(e) {
  return handleRequest_(e.parameter || {});
}

function doPost(e) {
  return handleRequest_(e.parameter || {});
}

function handleRequest_(params) {
  try {
    const action = params.action;

    switch (action) {
      case 'getProduct':
        return jsonOutput_(getProduct_(params.barcode));
      case 'registerProduct':
        return jsonOutput_(registerProduct_(params.barcode, params.productName));
      case 'getLocations':
        return jsonOutput_(getLocations_());
      case 'savePrice':
        return jsonOutput_(
          savePrice_({
            barcode: params.barcode,
            productName: params.productName,
            price: params.price,
            cadena: params.cadena,
            estado: params.estado,
            tienda: params.tienda,
          })
        );
      case 'savePricesBatch':
        return jsonOutput_(savePricesBatch_(params.payload));
      default:
        return jsonOutput_({
          success: false,
          message: 'Accion no soportada.',
        });
    }
  } catch (error) {
    return jsonOutput_({
      success: false,
      message: error.message || 'Error interno.',
    });
  }
}

function getProduct_(barcode) {
  validateRequired_(barcode, 'barcode');

  const sheet = getSheet_(SHEETS.PRODUCTS);
  const rows = getDataRows_(sheet);
  const targetBarcode = normalizeBarcode_(barcode);
  const match = rows.find((row) => normalizeBarcode_(row.barcode) === targetBarcode);

  return {
    success: true,
    found: Boolean(match),
    product: match ? { barcode: match.barcode, name: match.product_name } : null,
  };
}

function registerProduct_(barcode, productName) {
  validateRequired_(barcode, 'barcode');
  validateRequired_(productName, 'productName');

  const existing = getProduct_(barcode);
  if (existing.found) {
    return {
      success: false,
      message: 'Producto ya registrado',
    };
  }

  const sheet = getSheet_(SHEETS.PRODUCTS);
  sheet.appendRow([new Date(), String(barcode).trim(), String(productName).trim()]);

  return {
    success: true,
    message: 'Producto guardado correctamente.',
  };
}

function getLocations_() {
  const sheet = getSheet_(SHEETS.LOCATIONS);
  const rows = getDataRows_(sheet).map((row) => ({
    cadena: row.cadena,
    estado: row.estado,
    tienda: row.tienda,
  }));

  return {
    success: true,
    locations: rows,
  };
}

function savePrice_(payload) {
  ['barcode', 'productName', 'price', 'cadena', 'estado', 'tienda'].forEach((field) => {
    validateRequired_(payload[field], field);
  });

  const sheet = getSheet_(SHEETS.PRICES);
  sheet.appendRow([
    new Date(),
    String(payload.barcode).trim(),
    String(payload.productName).trim(),
    Number(payload.price),
    String(payload.cadena).trim(),
    String(payload.estado).trim(),
    String(payload.tienda).trim(),
  ]);

  return {
    success: true,
    message: 'Precio guardado correctamente.',
  };
}

function savePricesBatch_(payload) {
  validateRequired_(payload, 'payload');

  const parsed = JSON.parse(payload);
  const location = parsed.location || {};
  const items = Array.isArray(parsed.items) ? parsed.items : [];
  if (!items.length) {
    throw new Error('No hay registros para guardar.');
  }

  ['cadena', 'estado', 'tienda'].forEach((field) => {
    validateRequired_(location[field], field);
  });

  const errors = [];
  const rows = [];

  items.forEach((item, index) => {
    try {
      ['barcode', 'productName', 'price'].forEach((field) => {
        validateRequired_(item[field], field);
      });

      const numericPrice = Number(item.price);
      if (!numericPrice || numericPrice <= 0) {
        throw new Error('Precio invalido');
      }

      rows.push([
        new Date(),
        String(item.barcode).trim(),
        String(item.productName).trim(),
        numericPrice,
        String(location.cadena).trim(),
        String(location.estado).trim(),
        String(location.tienda).trim(),
      ]);
    } catch (error) {
      errors.push({
        index: index,
        barcode: item.barcode || '',
        message: error.message || 'Registro invalido',
      });
    }
  });

  if (rows.length) {
    const sheet = getSheet_(SHEETS.PRICES);
    const startRow = sheet.getLastRow() + 1;
    sheet.getRange(startRow, 1, rows.length, rows[0].length).setValues(rows);
  }

  return {
    success: true,
    savedCount: rows.length,
    errors: errors,
    message: rows.length ? 'Lote procesado correctamente.' : 'No se guardaron registros.',
  };
}

function getSheet_(sheetName) {
  const spreadsheet = SpreadsheetApp.openById(SPREADSHEET_ID);
  const sheet = spreadsheet.getSheetByName(sheetName);
  if (!sheet) {
    throw new Error('No existe la hoja: ' + sheetName);
  }
  return sheet;
}

function getDataRows_(sheet) {
  const values = sheet.getDataRange().getValues();
  if (values.length < 2) {
    return [];
  }

  const headers = values[0].map((header) => normalizeHeader_(header));
  return values.slice(1).map((row) => {
    const item = {};
    headers.forEach((header, index) => {
      item[header] = row[index];
    });
    return item;
  });
}

function normalizeHeader_(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_');
}

function normalize_(value) {
  return String(value || '').trim().toLowerCase();
}

function normalizeBarcode_(value) {
  const cleaned = String(value || '').trim().replace(/\s+/g, '').toLowerCase();
  if (!cleaned) {
    return '';
  }

  const withoutLeadingZeros = cleaned.replace(/^0+/, '');
  return withoutLeadingZeros || '0';
}

function validateRequired_(value, fieldName) {
  if (value === null || value === undefined || String(value).trim() === '') {
    throw new Error('Falta el campo requerido: ' + fieldName);
  }
}

function jsonOutput_(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(
    ContentService.MimeType.JSON
  );
}
