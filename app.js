const CONFIG = {
  apiBaseUrl: "https://script.google.com/macros/s/AKfycbxt56xAY-QGkZyWr-4vcfzirhJNXI0a3w4RRnRUik8rTkwK_TjTB26oXXzmviaggWD0GQ/exec",
  locationsCacheKey: "storecheck_locations_cache_v1",
  locationsCacheTtlMs: 6 * 60 * 60 * 1000,
  captureDraftKey: "storecheck_capture_draft_v1",
  requestTimeoutMs: 15000,
  barcodeFormats: ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "itf", "codabar"],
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
  captureLocked: false,
  captureItems: [],
  productCache: new Map(),
  submittingRegister: false,
  addingCaptureItem: false,
  submittingBatch: false,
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
  el.captureBarcodePreview = document.getElementById("capture-barcode-preview");
  el.captureProductPreview = document.getElementById("capture-product-preview");
  el.captureFeedback = document.getElementById("capture-feedback");
  el.captureScanBtn = document.getElementById("capture-scan-btn");
  el.captureAddBtn = document.getElementById("capture-add-btn");
  el.captureSubmitBtn = document.getElementById("capture-submit-btn");
  el.startCaptureBtn = document.getElementById("start-capture-btn");
  el.saveDraftBtn = document.getElementById("save-draft-btn");
  el.chainSelect = document.getElementById("chain-select");
  el.stateSelect = document.getElementById("state-select");
  el.storeSelect = document.getElementById("store-select");
  el.captureList = document.getElementById("capture-list");
  el.captureListEmpty = document.getElementById("capture-list-empty");
  el.captureInlineCounter = document.getElementById("capture-inline-counter");

  el.scannerModal = document.getElementById("scanner-modal");
  el.scannerVideo = document.getElementById("scanner-video");
  el.scannerReader = document.getElementById("scanner-reader");
  el.scannerHint = document.getElementById("scanner-hint");
  el.closeScannerBtn = document.getElementById("close-scanner-btn");

  el.submitModal = document.getElementById("submit-modal");
  el.closeSubmitModalBtn = document.getElementById("close-submit-modal-btn");
  el.confirmSubmitBtn = document.getElementById("confirm-submit-btn");
  el.submitLocationLabel = document.getElementById("submit-location-label");
  el.submitTotalCount = document.getElementById("submit-total-count");
  el.submitReadyCount = document.getElementById("submit-ready-count");
  el.submitMissingPriceCount = document.getElementById("submit-missing-price-count");
  el.submitMissingProductCount = document.getElementById("submit-missing-product-count");
  el.submitWarning = document.getElementById("submit-warning");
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

  el.captureBarcode.addEventListener("input", () => {
    el.captureBarcodePreview.textContent = sanitizeBarcode(el.captureBarcode.value) || "Pendiente";
  });
  el.captureBarcode.addEventListener("keydown", handleCaptureBarcodeKeydown);

  el.registerScanBtn.addEventListener("click", () => openScanner("register"));
  el.captureScanBtn.addEventListener("click", () => openScanner("capture"));
  el.closeScannerBtn.addEventListener("click", closeScanner);
  el.registerSubmitBtn.addEventListener("click", handleRegisterSubmit);
  el.captureAddBtn.addEventListener("click", handleCaptureAdd);
  el.captureSubmitBtn.addEventListener("click", openSubmitModal);
  el.startCaptureBtn.addEventListener("click", handleStartCapture);
  el.saveDraftBtn.addEventListener("click", handleSaveDraft);
  el.closeSubmitModalBtn.addEventListener("click", closeSubmitModal);
  el.confirmSubmitBtn.addEventListener("click", handleBatchSubmit);

  el.chainSelect.addEventListener("change", handleChainChange);
  el.stateSelect.addEventListener("change", handleStateChange);
  el.storeSelect.addEventListener("change", handleStoreChange);

  el.captureList.addEventListener("input", handleCaptureListInput);
  el.captureList.addEventListener("click", handleCaptureListClick);
  el.captureList.addEventListener("keydown", handleCaptureListKeydown);
}

async function initializeApp() {
  registerServiceWorker();
  await loadLocations();
  loadCaptureDraft();
  refreshCaptureUi();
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

  el.networkStatus.textContent = "Sin conexión. La captura en lote puede seguir, pero el envío necesita internet.";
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
  updateStartCaptureState();
}

function handleChainChange() {
  if (state.captureLocked) {
    return;
  }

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
  updateStartCaptureState();
}

function handleStateChange() {
  if (state.captureLocked) {
    return;
  }

  const chain = el.chainSelect.value;
  const stateValue = el.stateSelect.value;
  const stores = state.locations
    .filter((item) => item.cadena === chain && item.estado === stateValue)
    .map((item) => item.tienda)
    .filter(Boolean)
    .sort();

  fillSelect(el.storeSelect, [...new Set(stores)], "Selecciona tienda");
  el.storeSelect.disabled = !stateValue;
  updateStartCaptureState();
}

function handleStoreChange() {
  updateStartCaptureState();
}

function updateStartCaptureState() {
  const canStart = Boolean(el.chainSelect.value && el.stateSelect.value && el.storeSelect.value);
  el.startCaptureBtn.disabled = !canStart && !state.captureLocked;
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

function handleStartCapture() {
  const hasLocation = Boolean(el.chainSelect.value && el.stateSelect.value && el.storeSelect.value);
  if (!hasLocation) {
    setFeedback(el.captureFeedback, "Selecciona cadena, estado y tienda para iniciar.", "error");
    return;
  }

  state.captureLocked = !state.captureLocked;
  const disabled = state.captureLocked;
  el.chainSelect.disabled = disabled;
  el.stateSelect.disabled = disabled;
  el.storeSelect.disabled = disabled;
  el.captureBarcode.disabled = !disabled;
  el.captureScanBtn.disabled = !disabled;
  el.captureAddBtn.disabled = !disabled;
  el.saveDraftBtn.disabled = !disabled;
  el.startCaptureBtn.textContent = disabled ? "Cambiar ubicación" : "Iniciar captura";

  if (disabled) {
    setFeedback(el.captureFeedback, "Ubicación fijada. Ya puedes escanear varios productos.", "success");
    el.captureBarcode.focus();
  } else {
    setFeedback(el.captureFeedback, "Ubicación desbloqueada. Puedes cambiar la tienda.", "loading");
  }

  persistCaptureDraft();
  refreshCaptureUi();
}

async function handleCaptureAdd() {
  if (state.addingCaptureItem) {
    return;
  }

  if (!state.captureLocked) {
    setFeedback(el.captureFeedback, "Primero fija la ubicación con Iniciar captura.", "error");
    return;
  }

  const barcode = sanitizeBarcode(el.captureBarcode.value);
  if (!barcode) {
    setFeedback(el.captureFeedback, "Captura o escanea un código de barras.", "error");
    return;
  }

  const normalizedBarcode = normalizeBarcode(barcode);
  const existing = state.captureItems.find((item) => normalizeBarcode(item.barcode) === normalizedBarcode);
  if (existing) {
    setFeedback(el.captureFeedback, "Ese código ya está agregado en la lista.", "error");
    focusCapturePriceInput(existing.id);
    return;
  }

  state.addingCaptureItem = true;
  el.captureAddBtn.disabled = true;

  try {
    setFeedback(el.captureFeedback, "Buscando producto...", "loading");
    const product = await lookupProduct(barcode);

    const item = {
      id: createCaptureId(),
      barcode,
      productName: product?.name || "Producto no registrado",
      price: "",
      found: Boolean(product),
    };

    state.captureItems.unshift(item);
    el.captureBarcode.value = "";
    el.captureBarcodePreview.textContent = barcode;
    el.captureProductPreview.textContent = item.productName;
    setFeedback(
      el.captureFeedback,
      item.found ? "Producto agregado a la lista." : "Producto no registrado. Quedó marcado para revisión.",
      item.found ? "success" : "error"
    );

    persistCaptureDraft();
    refreshCaptureUi();
    if (item.found) {
      focusCapturePriceInput(item.id);
    }
  } catch (error) {
    setFeedback(el.captureFeedback, error.message, "error");
  } finally {
    state.addingCaptureItem = false;
    refreshCaptureUi();
  }
}

async function lookupProduct(barcode) {
  const cacheKey = normalizeBarcode(barcode);
  const cached = state.productCache.get(cacheKey);
  if (cached !== undefined) {
    return cached;
  }

  if (!navigator.onLine) {
    throw new Error("Sin conexión. No es posible validar productos nuevos ahora.");
  }

  const response = await apiRequest("getProduct", { barcode });
  const product = response.found ? response.product : null;
  state.productCache.set(cacheKey, product);
  return product;
}

function handleCaptureListInput(event) {
  if (event.target.dataset.role !== "capture-price") {
    return;
  }

  const item = state.captureItems.find((entry) => entry.id === event.target.dataset.id);
  if (!item) {
    return;
  }

  item.price = normalizePrice(event.target.value);
  persistCaptureDraft();
  refreshCaptureUi(false);
  syncCaptureItemVisual(item.id);
}

function handleCaptureListClick(event) {
  const removeButton = event.target.closest("[data-role='remove-capture']");
  if (!removeButton) {
    return;
  }

  state.captureItems = state.captureItems.filter((item) => item.id !== removeButton.dataset.id);
  persistCaptureDraft();
  refreshCaptureUi();
}

function handleCaptureBarcodeKeydown(event) {
  if (event.key !== "Enter") {
    return;
  }

  event.preventDefault();
  handleCaptureAdd();
}

function handleCaptureListKeydown(event) {
  if (event.target.dataset.role !== "capture-price" || event.key !== "Enter") {
    return;
  }

  event.preventDefault();
  el.captureBarcode.focus();
  el.captureBarcode.select();
}

function refreshCaptureUi(renderList = true) {
  const totals = getCaptureTotals();
  el.captureInlineCounter.textContent = `${totals.total} ${totals.total === 1 ? "registro" : "registros"}`;

  if (renderList) {
    renderCaptureList();
  }

  const canInteract = state.captureLocked && !state.addingCaptureItem && !state.submittingBatch;
  el.captureBarcode.disabled = !canInteract;
  el.captureScanBtn.disabled = !canInteract;
  el.captureAddBtn.disabled = !canInteract;
  el.saveDraftBtn.disabled = !state.captureLocked;
  el.captureSubmitBtn.disabled = !canSubmitBatch();
  el.startCaptureBtn.disabled = state.captureLocked ? false : !(el.chainSelect.value && el.stateSelect.value && el.storeSelect.value);
}

function renderCaptureList() {
  el.captureList.innerHTML = "";
  el.captureListEmpty.classList.toggle("hidden", state.captureItems.length > 0);

  state.captureItems.forEach((item) => {
    const status = getCaptureItemStatus(item);
    const article = document.createElement("article");
    article.className = `capture-item ${status.type}`;
    article.dataset.id = item.id;
    article.innerHTML = `
      <div class="capture-item-head">
        <span class="capture-barcode">${escapeHtml(item.barcode)}</span>
        <span class="summary-label">Precio rápido</span>
      </div>
      <p class="capture-product-name">${escapeHtml(item.productName)}</p>
      <div class="capture-row">
        <input
          id="price-${item.id}"
          class="capture-price-input"
          data-role="capture-price"
          data-id="${item.id}"
          type="number"
          min="0"
          step="0.01"
          inputmode="decimal"
          placeholder="0.00"
          value="${escapeHtml(item.price)}"
          ${item.found ? "" : "disabled"}
        />
        <div class="capture-status ${status.type}">${status.label}</div>
        <button
          class="ghost-btn remove-btn"
          data-role="remove-capture"
          data-id="${item.id}"
          type="button"
        >
          Quitar
        </button>
      </div>
    `;
    el.captureList.appendChild(article);
  });
}

function syncCaptureItemVisual(id) {
  const item = state.captureItems.find((entry) => entry.id === id);
  const card = el.captureList.querySelector(`.capture-item[data-id="${id}"]`);
  if (!item || !card) {
    return;
  }

  const status = getCaptureItemStatus(item);
  card.className = `capture-item ${status.type}`;
  const statusNode = card.querySelector(".capture-status");
  if (statusNode) {
    statusNode.className = `capture-status ${status.type}`;
    statusNode.textContent = status.label;
  }
}

function getCaptureTotals() {
  return state.captureItems.reduce(
    (acc, item) => {
      acc.total += 1;
      if (!item.found) {
        acc.missingProduct += 1;
      }
      if (!isValidPrice(item.price)) {
        acc.missingPrice += 1;
      }
      return acc;
    },
    { total: 0, missingPrice: 0, missingProduct: 0 }
  );
}

function getCaptureItemStatus(item) {
  if (!item.found) {
    return { type: "missing", label: "Producto no registrado" };
  }
  if (!isValidPrice(item.price)) {
    return { type: "pending", label: "Pendiente capturar precio" };
  }
  return { type: "ok", label: "Listo para envío" };
}

function canSubmitBatch() {
  return (
    state.captureLocked &&
    !state.submittingBatch &&
    state.captureItems.some((item) => item.found && isValidPrice(item.price))
  );
}

function openSubmitModal() {
  if (!canSubmitBatch()) {
    setFeedback(el.captureFeedback, "Necesitas al menos un registro válido antes de enviar.", "error");
    return;
  }

  const totals = getCaptureTotals();
  const readyCount = state.captureItems.filter((item) => item.found && isValidPrice(item.price)).length;
  const location = getCurrentLocation();

  el.submitLocationLabel.textContent = `${location.cadena} / ${location.estado} / ${location.tienda}`;
  el.submitTotalCount.textContent = String(totals.total);
  el.submitReadyCount.textContent = String(readyCount);
  el.submitMissingPriceCount.textContent = String(totals.missingPrice);
  el.submitMissingProductCount.textContent = String(totals.missingProduct);
  el.submitWarning.textContent =
    totals.missingPrice || totals.missingProduct
      ? "Solo se enviarán los productos con precio válido y producto registrado."
      : "Todo el lote está listo para enviarse.";

  el.submitModal.classList.remove("hidden");
  el.submitModal.setAttribute("aria-hidden", "false");
}

function closeSubmitModal() {
  el.submitModal.classList.add("hidden");
  el.submitModal.setAttribute("aria-hidden", "true");
}

async function handleBatchSubmit() {
  if (state.submittingBatch) {
    return;
  }

  if (!navigator.onLine) {
    setFeedback(el.captureFeedback, "Sin conexión. El envío por lote necesita internet.", "error");
    return;
  }

  const validItems = state.captureItems.filter((item) => item.found && isValidPrice(item.price));
  if (!validItems.length) {
    setFeedback(el.captureFeedback, "No hay registros válidos para enviar.", "error");
    return;
  }

  state.submittingBatch = true;
  closeSubmitModal();
  refreshCaptureUi(false);

  try {
    setFeedback(el.captureFeedback, `Enviando ${validItems.length} registros...`, "loading");

    const response = await apiRequest(
      "savePricesBatch",
      {
        payload: JSON.stringify({
          location: getCurrentLocation(),
          items: validItems.map((item) => ({
            barcode: item.barcode,
            productName: item.productName,
            price: normalizePrice(item.price),
          })),
        }),
      },
      "POST"
    );

    const failedIndexes = new Set((response.errors || []).map((entry) => entry.index));
    const keptItems = [];
    validItems.forEach((item, index) => {
      if (failedIndexes.has(index)) {
        keptItems.push(item);
      }
    });

    const invalidItems = state.captureItems.filter((item) => !item.found || !isValidPrice(item.price));
    state.captureItems = [...keptItems, ...invalidItems];

    persistCaptureDraft();
    refreshCaptureUi();

    if (response.errors?.length) {
      setFeedback(
        el.captureFeedback,
        `${response.savedCount || 0} enviados. ${response.errors.length} quedaron pendientes.`,
        "error"
      );
      return;
    }

    setFeedback(el.captureFeedback, `${response.savedCount || validItems.length} registros guardados correctamente.`, "success");
  } catch (error) {
    setFeedback(el.captureFeedback, error.message, "error");
  } finally {
    state.submittingBatch = false;
    refreshCaptureUi(false);
  }
}

function handleSaveDraft() {
  if (!state.captureLocked) {
    return;
  }
  persistCaptureDraft();
  setFeedback(el.captureFeedback, "Borrador guardado en este dispositivo.", "success");
}

function loadCaptureDraft() {
  try {
    const raw = localStorage.getItem(CONFIG.captureDraftKey);
    if (!raw) {
      return;
    }

    const draft = JSON.parse(raw);
    const location = draft.location || {};
    if (location.cadena) {
      el.chainSelect.value = location.cadena;
      handleChainChange();
    }
    if (location.estado) {
      el.stateSelect.value = location.estado;
      handleStateChange();
    }
    if (location.tienda) {
      el.storeSelect.value = location.tienda;
    }

    state.captureItems = Array.isArray(draft.items)
      ? draft.items.map((item) => ({
          id: item.id || createCaptureId(),
          barcode: sanitizeBarcode(item.barcode),
          productName: String(item.productName || "Producto no registrado"),
          price: normalizePrice(item.price),
          found: Boolean(item.found),
        }))
      : [];

    if (draft.locked && location.cadena && location.estado && location.tienda) {
      handleStartCapture();
    }

    refreshCaptureUi();
  } catch {
    localStorage.removeItem(CONFIG.captureDraftKey);
  }
}

function persistCaptureDraft() {
  localStorage.setItem(
    CONFIG.captureDraftKey,
    JSON.stringify({
      locked: state.captureLocked,
      location: getCurrentLocation(),
      items: state.captureItems,
    })
  );
}

function getCurrentLocation() {
  return {
    cadena: el.chainSelect.value,
    estado: el.stateSelect.value,
    tienda: el.storeSelect.value,
  };
}

function focusCapturePriceInput(id) {
  window.requestAnimationFrame(() => {
    const input = document.getElementById(`price-${id}`);
    if (!input) {
      return;
    }
    input.scrollIntoView({ block: "nearest", behavior: "smooth" });
    input.focus();
    input.select();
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
    el.captureBarcodePreview.textContent = barcode;
    await handleCaptureAdd();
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
      if (!el.scannerVideo.videoWidth || el.scannerVideo.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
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

function normalizeBarcode(value) {
  const cleaned = sanitizeBarcode(value).toLowerCase();
  if (!cleaned) {
    return "";
  }

  const withoutLeadingZeros = cleaned.replace(/^0+/, "");
  return withoutLeadingZeros || "0";
}

function normalizePrice(value) {
  return String(value || "").replace(",", ".").trim();
}

function isValidPrice(value) {
  return Number(normalizePrice(value)) > 0;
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

function createCaptureId() {
  return `capture-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
