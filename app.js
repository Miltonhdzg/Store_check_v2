const CONFIG = {
  apiBaseUrl: "https://script.google.com/macros/s/AKfycbxt56xAY-QGkZyWr-4vcfzirhJNXI0a3w4RRnRUik8rTkwK_TjTB26oXXzmviaggWD0GQ/exec",
  locationsCacheKey: "storecheck_locations_cache_v1",
  locationsCacheTtlMs: 6 * 60 * 60 * 1000,
  requestTimeoutMs: 15000,
  barcodeFormats: [
    "ean_13",
    "ean_8",
    "upc_a",
    "upc_e",
    "code_128",
    "code_39",
    "itf",
    "codabar",
  ],
};

const state = {
  activeTab: "register-panel",
  scanMode: null,
  scanner: null,
  scannerEngine: null,
  scannerActive: false,
  scannerFrameId: null,
  detector: null,
  detectorFormats: null,
  scanLock: false,
  videoStream: null,
  locations: [],
  currentProduct: null,
  submittingRegister: false,
  submittingPrice: false,
};

const el = {};

document.addEventListener("DOMContentLoaded", () => {
  bindElements();
  bindEvents();
  updateNetworkStatus();
  initializeApp();
});

function bindElements() {
  el.tabButtons = document.querySelectorAll(".tab-button");
  el.panels = document.querySelectorAll(".panel");
  el.networkStatus = document.getElementById("network-status");

  el.registerBarcode = document.getElementById("register-barcode");
  el.registerName = document.getElementById("register-name");
  el.registerBarcodePreview = document.getElementById("register-barcode-preview");
  el.registerFeedback = document.getElementById("register-feedback");
  el.registerScanBtn = document.getElementById("register-scan-btn");
  el.registerSubmitBtn = document.getElementById("register-submit-btn");

  el.captureBarcode = document.getElementById("capture-barcode");
  el.captureProductName = document.getElementById("capture-product-name");
  el.captureFeedback = document.getElementById("capture-feedback");
  el.captureScanBtn = document.getElementById("capture-scan-btn");
  el.captureLookupBtn = document.getElementById("capture-lookup-btn");
  el.captureSubmitBtn = document.getElementById("capture-submit-btn");
  el.chainSelect = document.getElementById("chain-select");
  el.stateSelect = document.getElementById("state-select");
  el.storeSelect = document.getElementById("store-select");
  el.priceInput = document.getElementById("price-input");

  el.scannerModal = document.getElementById("scanner-modal");
  el.scannerVideo = document.getElementById("scanner-video");
  el.scannerReader = document.getElementById("scanner-reader");
  el.scannerHint = document.getElementById("scanner-hint");
  el.closeScannerBtn = document.getElementById("close-scanner-btn");
}

function bindEvents() {
  el.tabButtons.forEach((button) => {
    button.addEventListener("click", () => switchTab(button.dataset.tabTarget));
  });

  window.addEventListener("online", updateNetworkStatus);
  window.addEventListener("offline", updateNetworkStatus);

  el.registerBarcode.addEventListener("input", () => {
    el.registerBarcodePreview.textContent = sanitizeBarcode(el.registerBarcode.value) || "Sin escanear";
  });

  el.registerScanBtn.addEventListener("click", () => openScanner("register"));
  el.captureScanBtn.addEventListener("click", () => openScanner("capture"));
  el.closeScannerBtn.addEventListener("click", closeScanner);
  el.registerSubmitBtn.addEventListener("click", handleRegisterSubmit);
  el.captureLookupBtn.addEventListener("click", handleCaptureLookup);
  el.captureSubmitBtn.addEventListener("click", handlePriceSubmit);

  el.chainSelect.addEventListener("change", handleChainChange);
  el.stateSelect.addEventListener("change", handleStateChange);
  el.storeSelect.addEventListener("change", updateCaptureSubmitState);

  el.captureBarcode.addEventListener("input", resetCaptureProduct);
  el.priceInput.addEventListener("input", updateCaptureSubmitState);
}

async function initializeApp() {
  registerServiceWorker();
  await loadLocations();
}

function switchTab(targetId) {
  state.activeTab = targetId;
  el.tabButtons.forEach((button) => {
    button.classList.toggle("active", button.dataset.tabTarget === targetId);
  });
  el.panels.forEach((panel) => {
    panel.classList.toggle("active", panel.id === targetId);
  });
}

function updateNetworkStatus() {
  if (navigator.onLine) {
    el.networkStatus.textContent = "En línea";
    el.networkStatus.className = "network-status online";
    return;
  }

  el.networkStatus.textContent = "Sin conexión. Puedes seguir capturando datos si ya cargaste catálogos.";
  el.networkStatus.className = "network-status offline";
}

async function loadLocations(forceRefresh = false) {
  const cached = getCachedLocations();
  if (cached && !forceRefresh) {
    state.locations = cached;
    populateChainOptions();
  }

  if (!navigator.onLine && cached) {
    return;
  }

  if (!isApiConfigured()) {
    setFeedback(el.captureFeedback, "Configura la URL de Apps Script para cargar ubicaciones.", "error");
    return;
  }

  try {
    setFeedback(el.captureFeedback, "Cargando ubicaciones...", "loading");
    const response = await apiRequest("getLocations");
    if (!Array.isArray(response.locations)) {
      throw new Error("Respuesta inválida del catálogo de ubicaciones.");
    }

    state.locations = response.locations;
    setCachedLocations(response.locations);
    populateChainOptions();
    clearFeedback(el.captureFeedback);
  } catch (error) {
    if (!cached) {
      setFeedback(el.captureFeedback, error.message, "error");
    }
  }
}

function populateChainOptions() {
  const chains = [...new Set(state.locations.map((item) => item.cadena).filter(Boolean))].sort();
  fillSelect(el.chainSelect, chains, "Selecciona cadena");
  fillSelect(el.stateSelect, [], "Selecciona estado");
  fillSelect(el.storeSelect, [], "Selecciona tienda");
  el.stateSelect.disabled = true;
  el.storeSelect.disabled = true;
}

function handleChainChange() {
  const chain = el.chainSelect.value;
  const states = [...new Set(
    state.locations
      .filter((item) => item.cadena === chain)
      .map((item) => item.estado)
      .filter(Boolean)
  )].sort();

  fillSelect(el.stateSelect, states, "Selecciona estado");
  fillSelect(el.storeSelect, [], "Selecciona tienda");
  el.stateSelect.disabled = !chain;
  el.storeSelect.disabled = true;
  updateCaptureSubmitState();
}

function handleStateChange() {
  const chain = el.chainSelect.value;
  const stateValue = el.stateSelect.value;
  const stores = state.locations
    .filter((item) => item.cadena === chain && item.estado === stateValue)
    .map((item) => item.tienda)
    .filter(Boolean)
    .sort();

  fillSelect(el.storeSelect, [...new Set(stores)], "Selecciona tienda");
  el.storeSelect.disabled = !stateValue;
  updateCaptureSubmitState();
}

function fillSelect(selectElement, values, placeholder) {
  selectElement.innerHTML = "";
  const defaultOption = document.createElement("option");
  defaultOption.value = "";
  defaultOption.textContent = placeholder;
  selectElement.appendChild(defaultOption);

  values.forEach((value) => {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = value;
    selectElement.appendChild(option);
  });
}

async function openScanner(mode) {
  state.scanMode = mode;
  el.scannerModal.classList.remove("hidden");
  el.scannerModal.setAttribute("aria-hidden", "false");
  el.scannerHint.textContent = "Apunta la cámara al código de barras.";

  try {
    if (await canUseNativeScanner()) {
      try {
        await startNativeScanner();
        return;
      } catch (_) {
        // Si el detector nativo falla, usa el escáner JS como respaldo.
      }
    }

    await startFallbackScanner();
  } catch (_) {
    await closeScanner();
    showGlobalError("No fue posible iniciar la cámara. Revisa permisos del navegador.");
  }
}

async function closeScanner() {
  el.scannerModal.classList.add("hidden");
  el.scannerModal.setAttribute("aria-hidden", "true");

  if (state.scannerFrameId) {
    window.cancelAnimationFrame(state.scannerFrameId);
    state.scannerFrameId = null;
  }

  if (state.videoStream) {
    state.videoStream.getTracks().forEach((track) => track.stop());
    state.videoStream = null;
  }

  if (el.scannerVideo) {
    el.scannerVideo.pause();
    el.scannerVideo.srcObject = null;
  }

  if (state.scanner && state.scannerActive && state.scannerEngine === "html5") {
    try {
      await state.scanner.stop();
      await state.scanner.clear();
    } catch (_) {
      // Ignora errores de cierre para no bloquear futuros intentos de escaneo.
    }
  }

  state.scannerEngine = null;
  state.scannerActive = false;
  state.scanLock = false;
  state.detector = null;
  resetScannerViewport();
}

async function onScanSuccess(decodedText) {
  const barcode = sanitizeBarcode(decodedText);
  if (!barcode || state.scanLock) {
    return;
  }

  state.scanLock = true;
  el.scannerHint.textContent = `Código detectado: ${barcode}`;
  await closeScanner();

  if (state.scanMode === "register") {
    el.registerBarcode.value = barcode;
    el.registerBarcodePreview.textContent = barcode;
    setFeedback(el.registerFeedback, "Código leído correctamente.", "success");
  }

  if (state.scanMode === "capture") {
    el.captureBarcode.value = barcode;
    setFeedback(el.captureFeedback, "Código leído. Buscando producto...", "loading");
    await handleCaptureLookup();
  }
}

async function canUseNativeScanner() {
  if (typeof BarcodeDetector === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    return false;
  }

  const formats = await getDetectorFormats();
  return formats.length > 0;
}

async function getDetectorFormats() {
  if (Array.isArray(state.detectorFormats)) {
    return state.detectorFormats;
  }

  try {
    if (typeof BarcodeDetector.getSupportedFormats !== "function") {
      state.detectorFormats = [...CONFIG.barcodeFormats];
      return state.detectorFormats;
    }

    const supported = await BarcodeDetector.getSupportedFormats();
    state.detectorFormats = CONFIG.barcodeFormats.filter((format) => supported.includes(format));
    return state.detectorFormats;
  } catch {
    state.detectorFormats = [];
    return state.detectorFormats;
  }
}

async function startNativeScanner() {
  resetScannerViewport("native");
  const formats = await getDetectorFormats();
  state.detector = new BarcodeDetector({ formats });
  state.videoStream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      facingMode: { ideal: "environment" },
      width: { ideal: 1280 },
      height: { ideal: 720 },
    },
  });

  el.scannerVideo.srcObject = state.videoStream;
  await el.scannerVideo.play();

  state.scannerEngine = "native";
  state.scannerActive = true;
  state.scanLock = false;
  el.scannerHint.textContent = "Escaneo rápido activado.";
  scheduleNativeDetection();
}

function scheduleNativeDetection() {
  if (!state.scannerActive || state.scannerEngine !== "native") {
    return;
  }

  state.scannerFrameId = window.requestAnimationFrame(async () => {
    try {
      if (
        !el.scannerVideo.videoWidth ||
        el.scannerVideo.readyState < HTMLMediaElement.HAVE_CURRENT_DATA
      ) {
        scheduleNativeDetection();
        return;
      }

      const detections = await state.detector.detect(el.scannerVideo);
      const match = detections.find((item) => sanitizeBarcode(item.rawValue));

      if (match?.rawValue) {
        await onScanSuccess(match.rawValue);
        return;
      }
    } catch (_) {
      // Si falla una detección puntual, el siguiente frame vuelve a intentar.
    }

    scheduleNativeDetection();
  });
}

async function startFallbackScanner() {
  if (typeof Html5Qrcode === "undefined") {
    throw new Error("No se pudo cargar la librería del escáner.");
  }

  resetScannerViewport("html5");

  if (!state.scanner) {
    state.scanner = new Html5Qrcode("scanner-reader");
  }

  await state.scanner.start(
    { facingMode: "environment" },
    {
      fps: 14,
      qrbox: { width: 280, height: 140 },
      aspectRatio: 1.7,
      formatsToSupport: getHtml5QrcodeFormats(),
    },
    onScanSuccess,
    () => {}
  );

  state.scannerEngine = "html5";
  state.scannerActive = true;
  state.scanLock = false;
  el.scannerHint.textContent = "Escáner de respaldo activado.";
}

function resetScannerViewport(mode = null) {
  el.scannerVideo.classList.toggle("hidden", mode !== "native");
  el.scannerReader.classList.toggle("hidden", mode !== "html5");

  if (mode !== "html5") {
    el.scannerReader.innerHTML = "";
  }
}

function getHtml5QrcodeFormats() {
  if (typeof Html5QrcodeSupportedFormats === "undefined") {
    return undefined;
  }

  return [
    Html5QrcodeSupportedFormats.EAN_13,
    Html5QrcodeSupportedFormats.EAN_8,
    Html5QrcodeSupportedFormats.UPC_A,
    Html5QrcodeSupportedFormats.UPC_E,
    Html5QrcodeSupportedFormats.CODE_128,
    Html5QrcodeSupportedFormats.CODE_39,
    Html5QrcodeSupportedFormats.ITF,
    Html5QrcodeSupportedFormats.CODABAR,
  ].filter(Boolean);
}

async function handleRegisterSubmit() {
  if (state.submittingRegister) {
    return;
  }

  const barcode = sanitizeBarcode(el.registerBarcode.value);
  const name = el.registerName.value.trim();

  if (!barcode || !name) {
    setFeedback(el.registerFeedback, "Captura código y nombre del producto.", "error");
    return;
  }

  if (!navigator.onLine) {
    setFeedback(el.registerFeedback, "Sin conexión. No es posible validar ni guardar el producto.", "error");
    return;
  }

  if (!isApiConfigured()) {
    setFeedback(el.registerFeedback, "Configura la URL de Apps Script antes de guardar.", "error");
    return;
  }

  state.submittingRegister = true;
  el.registerSubmitBtn.disabled = true;

  try {
    setFeedback(el.registerFeedback, "Validando código existente...", "loading");
    const validation = await apiRequest("getProduct", { barcode });

    if (validation.found) {
      setFeedback(el.registerFeedback, "Producto ya registrado", "error");
      return;
    }

    setFeedback(el.registerFeedback, "Guardando producto...", "loading");
    await apiRequest("registerProduct", { barcode, productName: name }, "POST");

    setFeedback(el.registerFeedback, "Producto guardado correctamente.", "success");
    el.registerBarcode.value = "";
    el.registerName.value = "";
    el.registerBarcodePreview.textContent = "Sin escanear";
  } catch (error) {
    setFeedback(el.registerFeedback, error.message, "error");
  } finally {
    state.submittingRegister = false;
    el.registerSubmitBtn.disabled = false;
  }
}

async function handleCaptureLookup() {
  const barcode = sanitizeBarcode(el.captureBarcode.value);
  if (!barcode) {
    setFeedback(el.captureFeedback, "Captura o escanea un código de barras.", "error");
    return;
  }

  if (!navigator.onLine) {
    setFeedback(el.captureFeedback, "Sin conexión. No es posible consultar productos ahora.", "error");
    return;
  }

  if (!isApiConfigured()) {
    setFeedback(el.captureFeedback, "Configura la URL de Apps Script antes de buscar.", "error");
    return;
  }

  try {
    resetCaptureProduct();
    setFeedback(el.captureFeedback, "Buscando producto...", "loading");
    const response = await apiRequest("getProduct", { barcode });

    if (!response.found) {
      setFeedback(el.captureFeedback, "Producto no registrado", "error");
      return;
    }

    state.currentProduct = response.product;
    el.captureProductName.textContent = response.product.name;
    el.priceInput.disabled = false;
    updateCaptureSubmitState();
    setFeedback(el.captureFeedback, "Producto encontrado.", "success");
  } catch (error) {
    setFeedback(el.captureFeedback, error.message, "error");
  }
}

function resetCaptureProduct() {
  state.currentProduct = null;
  el.captureProductName.textContent = "Pendiente";
  el.priceInput.disabled = true;
  el.priceInput.value = "";
  updateCaptureSubmitState();
}

function updateCaptureSubmitState() {
  const ready =
    Boolean(state.currentProduct) &&
    Boolean(el.chainSelect.value) &&
    Boolean(el.stateSelect.value) &&
    Boolean(el.storeSelect.value) &&
    Number(el.priceInput.value) > 0 &&
    !state.submittingPrice;

  el.captureSubmitBtn.disabled = !ready;
}

async function handlePriceSubmit() {
  if (state.submittingPrice) {
    return;
  }

  const barcode = sanitizeBarcode(el.captureBarcode.value);
  const price = Number(el.priceInput.value);

  if (!state.currentProduct || !barcode || price <= 0) {
    setFeedback(el.captureFeedback, "Completa la búsqueda del producto y el precio.", "error");
    return;
  }

  if (!navigator.onLine) {
    setFeedback(el.captureFeedback, "Sin conexión. No es posible guardar la captura.", "error");
    return;
  }

  state.submittingPrice = true;
  updateCaptureSubmitState();

  try {
    setFeedback(el.captureFeedback, "Guardando precio...", "loading");
    await apiRequest(
      "savePrice",
      {
        barcode,
        productName: state.currentProduct.name,
        price: price.toFixed(2),
        cadena: el.chainSelect.value,
        estado: el.stateSelect.value,
        tienda: el.storeSelect.value,
      },
      "POST"
    );

    setFeedback(el.captureFeedback, "Precio guardado correctamente.", "success");
    el.captureBarcode.value = "";
    el.captureProductName.textContent = "Pendiente";
    el.priceInput.value = "";
    el.priceInput.disabled = true;
    state.currentProduct = null;
    updateCaptureSubmitState();
  } catch (error) {
    setFeedback(el.captureFeedback, error.message, "error");
  } finally {
    state.submittingPrice = false;
    updateCaptureSubmitState();
  }
}

async function apiRequest(action, params = {}, method = "GET") {
  if (!isApiConfigured()) {
    throw new Error("Falta configurar la URL del backend.");
  }

  const url = new URL(CONFIG.apiBaseUrl);
  url.searchParams.set("action", action);

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), CONFIG.requestTimeoutMs);

  try {
    let response;
    if (method === "GET") {
      Object.entries(params).forEach(([key, value]) => {
        url.searchParams.set(key, value);
      });
      response = await fetch(url.toString(), {
        method: "GET",
        signal: controller.signal,
      });
    } else {
      const body = new URLSearchParams({ action, ...params });
      response = await fetch(CONFIG.apiBaseUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
        },
        body: body.toString(),
        signal: controller.signal,
      });
    }

    if (!response.ok) {
      throw new Error(`Error HTTP ${response.status}`);
    }

    const data = await response.json();
    if (!data.success) {
      throw new Error(data.message || "No fue posible completar la solicitud.");
    }
    return data;
  } catch (error) {
    if (error.name === "AbortError") {
      throw new Error("La solicitud tardó demasiado. Revisa tu conexión e inténtalo de nuevo.");
    }
    throw error;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

function sanitizeBarcode(value) {
  return String(value || "").replace(/[^\dA-Za-z-]/g, "").trim();
}

function setFeedback(element, message, type) {
  element.textContent = message;
  element.className = `feedback ${type}`;
}

function clearFeedback(element) {
  element.textContent = "";
  element.className = "feedback";
}

function showGlobalError(message) {
  const target = state.activeTab === "capture-panel" ? el.captureFeedback : el.registerFeedback;
  setFeedback(target, message, "error");
}

function getCachedLocations() {
  try {
    const raw = localStorage.getItem(CONFIG.locationsCacheKey);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw);
    const expired = Date.now() - parsed.timestamp > CONFIG.locationsCacheTtlMs;
    if (expired || !Array.isArray(parsed.data)) {
      localStorage.removeItem(CONFIG.locationsCacheKey);
      return null;
    }
    return parsed.data;
  } catch {
    return null;
  }
}

function setCachedLocations(locations) {
  localStorage.setItem(
    CONFIG.locationsCacheKey,
    JSON.stringify({
      timestamp: Date.now(),
      data: locations,
    })
  );
}

function isApiConfigured() {
  return Boolean(CONFIG.apiBaseUrl) && !CONFIG.apiBaseUrl.includes("PASTE_YOUR_APPS_SCRIPT");
}

function registerServiceWorker() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
}
