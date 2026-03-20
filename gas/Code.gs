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
  const match = rows.find((row) => normalize_(row.barcode) === normalize_(barcode));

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
