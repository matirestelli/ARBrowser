console.log("Mind AR starting with multiple targets...");

const statusEl = document.getElementById("status");
const tipsEl = document.getElementById("tips");
const previewEl = document.getElementById("preview");

let foundCount = 0;
let texturesApplied = {};
const detectedTargets = new Set();

// Placement state
let dragging = false;
let screenGhost = null;
let activeTargetEntity = null;
let pendingPlacement = null;
let realtimeUnsubscribe = null;
let currentDragKind = null;
let currentDragModelId = null;

// Track what user selected
let isDrawingMode = false;
let isModelMode = false;

// Overlay drag helpers & status snapshots
const modelOverlayEl = document.getElementById("modelOverlay");
const overlayInnerEl = document.getElementById("overlayInner");
let overlayDragState = null;
let statusSnapshot = null;
let lastNoMarkerNotice = 0;
const DEFAULT_OVERLAY_MARGIN = 12;
const IS_IOS = /iP(ad|hone|od)/i.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
let pendingGhostRequest = null;

// -------------------------
// 1) DETERMINE MODE & APPLY
// -------------------------
function determineContentMode() {
  // ALWAYS check fresh from localStorage
  const drawingData = localStorage.getItem("userDrawing");
  const preferDrawingRaw = localStorage.getItem("preferDrawing");
  const preferDrawing = preferDrawingRaw === "true" || preferDrawingRaw === "1";
  const selectedModel = localStorage.getItem("selectedModel");

  console.log(
    "Checking mode - preferDrawing:",
    preferDrawingRaw,
    "hasDrawing:",
    !!drawingData,
    "hasModel:",
    !!selectedModel
  );

  if (preferDrawing && drawingData) {
    isDrawingMode = true;
    isModelMode = false;
    console.log("✓ MODE: Drawing");
    return;
  }

  // Clear stale preferDrawing flag if no drawing present
  if (preferDrawing && !drawingData) {
    try { localStorage.removeItem("preferDrawing"); } catch (e) {}
  }

  if (selectedModel) {
    isDrawingMode = false;
    isModelMode = true;
    console.log("✓ MODE: 3D Model (selection)");
    return;
  }

  if (drawingData) {
    isDrawingMode = true;
    isModelMode = false;
    console.log("✓ MODE: Drawing (fallback)");
    return;
  }

  isDrawingMode = false;
  isModelMode = true;
  console.log("✓ MODE: 3D Model (default)");
}

function applyDrawingTextureToAll() {
  if (!isDrawingMode) {
    console.log("Not in drawing mode, skipping texture application");
    return;
  }
  
  const drawingData = localStorage.getItem("userDrawing");
  if (!drawingData) {
    statusEl.innerHTML = `
      <div><strong>No Drawing Found</strong></div>
      <div style="font-size:12px;margin-top:5px">Please go back and create a drawing</div>`;
    return;
  }
  
  console.log("Applying drawing texture to all canvas3d elements");
  document.querySelectorAll(".canvas3d").forEach((el) => {
    const targetIndex = el.getAttribute("data-target");
    applyDrawingTexture(el, targetIndex);
  });
}

function applyDrawingTexture(canvas3dEl, targetIndex, options = {}) {
  const mesh = canvas3dEl.getObject3D("mesh");
  if (!mesh) {
    canvas3dEl.addEventListener("model-loaded", applyTextureToMesh);
  } else {
    applyTextureToMesh();
  }

  function applyTextureToMesh() {
    const mesh = canvas3dEl.getObject3D("mesh");
    if (!mesh) return;
    let done = false;
    mesh.traverse((child) => {
      if (!child.isMesh || !child.material || done) return;
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (const mat of mats) {
        if (mat.name === "FrontMaterial") {
          paint(mat);
          done = true;
          break;
        }
      }
    });
  }

  function paint(material) {
    const cnv = document.createElement("canvas");
    cnv.width = 1536; 
    cnv.height = 1024;
    const ctx = cnv.getContext("2d");
    ctx.fillStyle = "#fff"; 
    ctx.fillRect(0, 0, cnv.width, cnv.height);

    const img = new Image();
    img.onload = () => {
      const s = 0.35, w = cnv.width * s, h = cnv.height * s;
      ctx.drawImage(img, (cnv.width - w) / 2, (cnv.height - h) / 2, w, h);
      const tex = new AFRAME.THREE.CanvasTexture(cnv);
      tex.needsUpdate = true; 
      tex.encoding = AFRAME.THREE.sRGBEncoding;
      material.map = tex; 
      material.needsUpdate = true;

      if (!options.skipStatus && targetIndex !== undefined && targetIndex !== null) {
        texturesApplied[targetIndex] = true;
        const applied = Object.keys(texturesApplied).length;
        statusEl.innerHTML = `
          <div><strong>Drawing Applied to ${applied} Target(s)</strong></div>
          <div style="font-size:12px;margin-top:5px">Scan any marker to see your art</div>`;
        statusEl.style.background = "rgba(0,150,0,0.9)";
        console.log(`Drawing texture applied to target ${targetIndex}`);
      }
    };
    img.onerror = () => console.error("Failed to load drawing");
    img.src = localStorage.getItem("userDrawing");
  }
}

// -------------------------
// 2) MODEL LIST + OVERLAY
// -------------------------
let MODELS = [];
let selectedModelId = null;

async function loadModelsManifest() {
  try {
    const res = await fetch("/api/models.json");
    const json = await res.json();
    if (Array.isArray(json) && json.length) MODELS = json;
  } catch { /* ignore */ }
  
  if (!MODELS.length) {
    MODELS = [
      { id: "model-cactus", src: "/models/model-cactus/scene.gltf", label: "Cactus" },
      { id: "model-flowers_in_vase", src: "/models/model-flowers_in_vase/scene.gltf", label: "Flowers" },
      { id: "model-monster_plant", src: "/models/model-monster_plant/scene.gltf", label: "Monster Plant" },
    ];
  }
  
  // Honor previous selection
  try {
    const sel = JSON.parse(localStorage.getItem("selectedModel") || "null");
    selectedModelId = sel?.id || MODELS[0].id;
  } catch { 
    selectedModelId = MODELS[0].id; 
  }
}

function updateOverlayModel(modelId) {
  const overlay = document.getElementById("overlayModel");
  if (!overlay) return;
  overlay.innerHTML = "";

  // ALWAYS re-check mode fresh
  determineContentMode();

  // If drawing mode, show drawing as IMAGE (not model-viewer)
  if (isDrawingMode) {
    const drawing = localStorage.getItem("userDrawing");
    if (drawing) {
      const img = document.createElement("img");
      img.src = drawing;
      img.style.maxWidth = "100%";
      img.style.maxHeight = "100%";
      img.style.objectFit = "contain";
      img.style.pointerEvents = "none";
      overlay.appendChild(img);
      console.log("Overlay showing: Drawing (image)");
      return;
    }
  }

  // Model mode - prefer lightweight preview on constrained devices
  const model = MODELS.find(m => m.id === modelId) || MODELS[0];
  
  if (IS_IOS) {
    const label = document.createElement("div");
    label.style.width = "100%";
    label.style.height = "100%";
    label.style.display = "flex";
    label.style.alignItems = "center";
    label.style.justifyContent = "center";
    label.style.color = "white";
    label.style.fontSize = "14px";
    label.style.fontWeight = "700";
    label.style.padding = "8px";
    label.style.textAlign = "center";
    label.textContent = model.label || "Model ready";
    overlay.appendChild(label);
    console.log("Overlay showing: Model label (iOS-safe) -", model.label);
    return;
  }

  // Check if model-viewer is available
  if (typeof window.customElements !== 'undefined' && window.customElements.get('model-viewer')) {
    const mv = document.createElement("model-viewer");
    mv.setAttribute("src", model.src);
    mv.setAttribute("reveal", "interaction");
    mv.setAttribute("interaction-prompt", "none");
    mv.setAttribute("camera-controls", "");
    mv.style.width = "100%";
    mv.style.height = "100%";
    mv.style.pointerEvents = "none";
    overlay.appendChild(mv);
    console.log("Overlay showing: 3D Model (model-viewer) -", model.label);
  } else {
    // Fallback: show a placeholder or simple image
    const placeholder = document.createElement("div");
    placeholder.style.width = "100%";
    placeholder.style.height = "100%";
    placeholder.style.display = "flex";
    placeholder.style.alignItems = "center";
    placeholder.style.justifyContent = "center";
    placeholder.style.color = "white";
    placeholder.style.fontSize = "14px";
    placeholder.textContent = model.label || "3D Model";
    overlay.appendChild(placeholder);
    console.log("Overlay showing: Model placeholder -", model.label);
  }
}

function refreshOverlayDisplay() {
  try {
    const sel = JSON.parse(localStorage.getItem("selectedModel") || "null");
    if (sel?.id) selectedModelId = sel.id;
  } catch {}
  updateOverlayModel(selectedModelId);
}

// Listen for storage changes from other tabs/pages
window.addEventListener("storage", (e) => {
  if (["selectedModel", "userDrawing", "preferDrawing"].includes(e.key)) {
    console.log("🔄 Storage changed:", e.key, "- refreshing display");
    setTimeout(refreshOverlayDisplay, 100);
  }
});

// Also check when window gets focus (user came back from selection page)
window.addEventListener("focus", () => {
  console.log("🔄 Window focused - checking for updates");
  setTimeout(refreshOverlayDisplay, 100);
});

document.addEventListener("model-viewer-ready", () => {
  if (!IS_IOS) {
    console.log("model-viewer registered - refreshing overlay");
    setTimeout(refreshOverlayDisplay, 0);
  }
});

function resetOverlayPosition() {
  if (!modelOverlayEl) return;
  modelOverlayEl.classList.remove("drag-active");
  modelOverlayEl.style.transition = "";
  modelOverlayEl.style.width = "";
  modelOverlayEl.style.height = "";
  modelOverlayEl.style.left = `${DEFAULT_OVERLAY_MARGIN}px`;
  modelOverlayEl.style.right = `${DEFAULT_OVERLAY_MARGIN}px`;
  modelOverlayEl.style.bottom = `${DEFAULT_OVERLAY_MARGIN}px`;
  modelOverlayEl.style.top = "auto";
}

function startOverlayDrag(clientX, clientY) {
  if (!modelOverlayEl) return;
  const containerRect = modelOverlayEl.getBoundingClientRect();
  const targetRect = overlayInnerEl
    ? overlayInnerEl.getBoundingClientRect()
    : containerRect;
  const startX = Number.isFinite(clientX) ? clientX : targetRect.left + targetRect.width / 2;
  const startY = Number.isFinite(clientY) ? clientY : targetRect.top + targetRect.height / 2;

  overlayDragState = {
    offsetX: startX - targetRect.left,
    offsetY: startY - targetRect.top,
    width: targetRect.width,
    height: targetRect.height,
  };

  modelOverlayEl.classList.add("drag-active");
  modelOverlayEl.style.transition = "";
  modelOverlayEl.style.width = `${targetRect.width}px`;
  modelOverlayEl.style.height = `${targetRect.height}px`;
  modelOverlayEl.style.left = `${targetRect.left}px`;
  modelOverlayEl.style.top = `${targetRect.top}px`;
  modelOverlayEl.style.right = "auto";
  modelOverlayEl.style.bottom = "auto";

  updateOverlayPosition(startX, startY);
}

function updateOverlayPosition(clientX, clientY) {
  if (!overlayDragState || !modelOverlayEl) return;
  const x = Number.isFinite(clientX) ? clientX : window.innerWidth / 2;
  const y = Number.isFinite(clientY) ? clientY : window.innerHeight / 2;

  const newLeft = x - overlayDragState.offsetX;
  const newTop = y - overlayDragState.offsetY;
  const maxLeft = Math.max(DEFAULT_OVERLAY_MARGIN, window.innerWidth - overlayDragState.width - DEFAULT_OVERLAY_MARGIN);
  const maxTop = Math.max(DEFAULT_OVERLAY_MARGIN, window.innerHeight - overlayDragState.height - DEFAULT_OVERLAY_MARGIN);

  const clampedLeft = Math.min(Math.max(newLeft, DEFAULT_OVERLAY_MARGIN), maxLeft);
  const clampedTop = Math.min(Math.max(newTop, DEFAULT_OVERLAY_MARGIN), maxTop);

  modelOverlayEl.style.left = `${clampedLeft}px`;
  modelOverlayEl.style.top = `${clampedTop}px`;
}

function finishOverlayDrag() {
  if (!modelOverlayEl) return;
  if (overlayDragState) {
    modelOverlayEl.style.transition = "left 0.2s ease, top 0.2s ease";
  }
  resetOverlayPosition();
  overlayDragState = null;
  setTimeout(() => {
    if (modelOverlayEl) modelOverlayEl.style.transition = "";
  }, 220);
}

if (modelOverlayEl) {
  resetOverlayPosition();
}

// Allow starting drag from the bottom overlay
if (overlayInnerEl) {
  // Use both pointer and touch events
  overlayInnerEl.addEventListener("pointerdown", handleOverlayPointerDown, { passive: false });
  overlayInnerEl.addEventListener("touchstart", handleOverlayTouchStart, { passive: false });
  
  // Add move and up handlers to document for better tracking
  document.addEventListener("pointermove", handlePointerMove, { passive: false });
  document.addEventListener("pointerup", handlePointerUp, { passive: false });
  document.addEventListener("touchmove", handleTouchMove, { passive: false });
  document.addEventListener("touchend", handleTouchEnd, { passive: false });
}

function handleOverlayPointerDown(e) {
  e.preventDefault();
  e.stopPropagation();
  
  console.log("Drag started from overlay (pointer)");
  
  // Re-check mode
  determineContentMode();

  if (isDrawingMode) {
    const drawingData = localStorage.getItem("userDrawing");
    if (!drawingData) {
      showPlacementAlert("Save a drawing first, then drag it into AR.", 3000);
      finishOverlayDrag();
      return;
    }
  }
  
  overlayInnerEl.setPointerCapture?.(e.pointerId);
  statusSnapshot = { html: statusEl.innerHTML, background: statusEl.style.background };
  startOverlayDrag(e.clientX, e.clientY);
  lastNoMarkerNotice = 0;

  currentDragKind = isDrawingMode ? "drawing" : "model";
  currentDragModelId = isDrawingMode ? null : selectedModelId;
  
  // Create ghost immediately
  const ghost = ensureScreenGhost(currentDragModelId);
  if (!ghost) {
    console.error("Failed to create ghost");
    currentDragKind = null;
    currentDragModelId = null;
    finishOverlayDrag();
    return;
  }
  ghost.object3D.visible = true;
  dragging = true;
  
  console.log(
    "Drag initiated with",
    currentDragKind === "drawing" ? "drawing canvas" : `model: ${currentDragModelId}`
  );
  console.log("Ghost created:", !!screenGhost);
}

function handleOverlayTouchStart(e) {
  e.preventDefault();
  e.stopPropagation();
  
  console.log("Drag started from overlay (touch)");
  const touch = e.touches && e.touches[0];
  
  // Re-check mode
  determineContentMode();

  if (isDrawingMode) {
    const drawingData = localStorage.getItem("userDrawing");
    if (!drawingData) {
      showPlacementAlert("Save a drawing first, then drag it into AR.", 3000);
      finishOverlayDrag();
      return;
    }
  }
  
  if (touch) {
    statusSnapshot = { html: statusEl.innerHTML, background: statusEl.style.background };
    startOverlayDrag(touch.clientX, touch.clientY);
  } else {
    startOverlayDrag();
  }
  lastNoMarkerNotice = 0;

  currentDragKind = isDrawingMode ? "drawing" : "model";
  currentDragModelId = isDrawingMode ? null : selectedModelId;
  
  // Create ghost immediately
  const ghost = ensureScreenGhost(currentDragModelId);
  if (!ghost) {
    console.error("Failed to create ghost");
    currentDragKind = null;
    currentDragModelId = null;
    finishOverlayDrag();
    return;
  }
  ghost.object3D.visible = true;
  dragging = true;
  
  console.log(
    "Drag initiated with",
    currentDragKind === "drawing" ? "drawing canvas" : `model: ${currentDragModelId}`
  );
  console.log("Ghost created:", !!screenGhost);
}

// -------------------------
// 3) SCENE HOOKS
// -------------------------
function initSceneHooks(sceneEl) {
  setTimeout(() => {
    const system = sceneEl?.systems?.["mindar-image-system"];
    statusEl.innerHTML = system ? `
      <div><strong>Mind AR Ready - Scanning…</strong></div>
      <div style="font-size:12px;margin-top:5px">Point camera at any marker</div>`
      : `<div><strong>Mind AR Error</strong></div>
         <div style="font-size:12px;margin-top:5px">System init failed</div>`;
  }, 400);

  // Apply drawing textures if in drawing mode
  setTimeout(() => { 
    try { 
      determineContentMode();
      if (isDrawingMode) {
        applyDrawingTextureToAll(); 
      } else {
        console.log("Model mode - textures not applied");
      }
    } catch(e) { 
      console.warn("Texture application error:", e); 
    } 
  }, 800);

  const targets = document.querySelectorAll("[mindar-image-target]");
  targets.forEach((entity, index) => {
    entity.addEventListener("targetFound", async () => {
      detectedTargets.add(index);
      activeTargetEntity = entity;
      
      const hasTexture = texturesApplied[index];
      const contentType = isDrawingMode ? "your drawing" : "AR space";
      
      statusEl.innerHTML = `
        <div><strong>MARKER ${index} DETECTED!</strong></div>
        <div style="font-size:12px;margin-top:5px">${hasTexture ? "Your drawing is visible" : contentType + " ready"}</div>`;
      statusEl.style.background = "rgba(0,200,0,0.9)";
      
      if (tipsEl) tipsEl.style.display = "none";
      if (previewEl && isModelMode) previewEl.style.display = "block";
      if (previewEl && isDrawingMode) previewEl.style.display = "none";

      // Restore placements for this marker (only in model mode)
      if (isModelMode) {
        try {
          if (window.Placements?.fetchByMarker) {
            const items = await window.Placements.fetchByMarker(String(index));
            items.forEach(p => instantiatePlacementOnMarker(entity, p));
          }
        } catch (e) { 
          console.warn("fetchByMarker failed", e); 
        }

        try {
          if (window.Placements?.onMarkerChanges) {
            if (realtimeUnsubscribe) realtimeUnsubscribe();
            realtimeUnsubscribe = window.Placements.onMarkerChanges(String(index), (items) => {
              items.forEach(p => instantiatePlacementOnMarker(entity, p));
            });
          }
        } catch (e) { 
          console.warn("onMarkerChanges failed", e); 
        }
      }
    });

    entity.addEventListener("targetLost", () => {
      const anyVisible = Array.from(targets).some(e => e.object3D?.visible);
      if (!anyVisible) {
        statusEl.innerHTML = `
          <div><strong>Scanning… (${detectedTargets.size} unique markers found)</strong></div>
          <div style="font-size:12px;margin-top:5px">Point camera at any marker</div>`;
        statusEl.style.background = "rgba(200,100,0,0.9)";
        if (tipsEl) tipsEl.style.display = "block";
        if (previewEl) previewEl.style.display = "block";
        activeTargetEntity = null;
        
        if (realtimeUnsubscribe) { 
          try { realtimeUnsubscribe(); } 
          catch {} 
          realtimeUnsubscribe = null; 
        }
      }
    });
  });
}

// Attach once a-scene is ready
(function attachOnce() {
  const scene = document.querySelector("a-scene");
  if (!scene) return;

  const startHooks = () => initSceneHooks(scene);

  if (scene.hasLoaded || scene.rendererInitialized) {
    startHooks();
  } else {
    scene.addEventListener("renderstart", startHooks, { once: true });

    setTimeout(() => {
      if (!scene.renderer) {
        console.warn("A-Frame renderer failed to initialize promptly");
        const statusBox = document.getElementById("status");
        if (statusBox) {
          statusBox.innerHTML = `
            <div><strong>Still starting camera…</strong></div>
            <div style="font-size:12px;margin-top:5px">If this persists, reload the page or close other AR tabs.</div>`;
          statusBox.style.background = "rgba(120,0,0,0.9)";
        }
      }
    }, 3500);
  }
})();

// -------------------------
// 4) DRAG → RAYCAST → PLACE
// -------------------------
function getIntersectionsFromPointer(clientX, clientY, sceneEl, targetObject3D) {
  if (!sceneEl || !sceneEl.canvas) {
    return [];
  }
  const rect = sceneEl.canvas.getBoundingClientRect();
  const x = ((clientX - rect.left) / rect.width) * 2 - 1;
  const y = -((clientY - rect.top) / rect.height) * 2 + 1;

  const raycaster = new AFRAME.THREE.Raycaster();
  raycaster.setFromCamera({ x, y }, sceneEl.camera);
  try { 
    return raycaster.intersectObject(targetObject3D, true) || []; 
  } catch { 
    return []; 
  }
}

function worldToMarkerLocal(markerObject3D, worldPosition) {
  const inv = new AFRAME.THREE.Matrix4().copy(markerObject3D.matrixWorld).invert();
  return worldPosition.clone().applyMatrix4(inv);
}

async function finalizePlacement(markerIndex, modelId, worldPosition, worldQuaternion, scale) {
  const targetEntity = document.querySelectorAll("[mindar-image-target]")[markerIndex];
  if (!targetEntity) return null;
  
  const localPos = worldToMarkerLocal(targetEntity.object3D, worldPosition);
  const placement = {
    id: null,
    markerId: String(markerIndex),
    modelId,
    position: { x: localPos.x, y: localPos.y, z: localPos.z },
    rotation: { 
      x: worldQuaternion.x, 
      y: worldQuaternion.y, 
      z: worldQuaternion.z, 
      w: worldQuaternion.w 
    },
    scale: { x: scale, y: scale, z: scale },
    timestamp: Date.now()
  };
  
  try {
    if (window.Placements?.save) {
      const res = await window.Placements.save(placement);
      placement.id = res.id;
      console.log("💾 Placement saved:", placement.id);
    }
  } catch (e) { 
    console.warn("save failed", e); 
  }
  
  return placement;
}

function instantiatePlacementOnMarker(targetEntity, placement) {
  if (placement.id) {
    const exists = targetEntity.querySelector(`[data-placement-id="${placement.id}"]`);
    if (exists) return;
  }
  
  const model = MODELS.find(m => m.id === placement.modelId) || MODELS[0];
  const aEntity = document.createElement("a-entity");
  const modelEl = document.createElement("a-gltf-model");
  
  modelEl.setAttribute("src", model.src);
  modelEl.setAttribute("scale", `${placement.scale.x} ${placement.scale.y} ${placement.scale.z}`);
  modelEl.setAttribute("position", `${placement.position.x} ${placement.position.y} ${placement.position.z}`);
  modelEl.setAttribute("animation-mixer", "");
  
  const quat = new AFRAME.THREE.Quaternion(
    placement.rotation.x, 
    placement.rotation.y, 
    placement.rotation.z, 
    placement.rotation.w
  );
  const euler = new AFRAME.THREE.Euler().setFromQuaternion(quat);
  const deg = (r) => (r * 180) / Math.PI;
  modelEl.setAttribute("rotation", `${deg(euler.x)} ${deg(euler.y)} ${deg(euler.z)}`);
  
  aEntity.appendChild(modelEl);
  if (placement.id) aEntity.setAttribute("data-placement-id", placement.id);
  
  targetEntity.appendChild(aEntity);
  console.log("✅ Placement instantiated on marker");
}

function instantiateDrawingPlacementOnMarker(targetEntity, worldPosition, worldQuaternion, scale) {
  if (!targetEntity) {
    console.warn("No target entity for drawing placement");
    return null;
  }

  const markerObject3D = targetEntity.object3D;
  if (!markerObject3D) {
    console.warn("Target entity lacks object3D for drawing placement");
    return null;
  }

  const localPosVec = worldToMarkerLocal(markerObject3D, worldPosition);

  const markerQuat = new AFRAME.THREE.Quaternion();
  markerObject3D.getWorldQuaternion(markerQuat);
  const localQuat = markerQuat.clone().invert().multiply(worldQuaternion.clone());
  const euler = new AFRAME.THREE.Euler().setFromQuaternion(localQuat);
  const deg = (r) => (r * 180) / Math.PI;

  const container = document.createElement("a-entity");
  const drawingModel = document.createElement("a-gltf-model");
  const placementId = `drawing-${Date.now()}`;

  drawingModel.setAttribute("src", "#canvasModel");
  drawingModel.classList.add("canvas3d");
  drawingModel.setAttribute("data-target", placementId);
  drawingModel.setAttribute("scale", `${scale} ${scale} ${scale}`);
  drawingModel.setAttribute("position", `${localPosVec.x} ${localPosVec.y} ${localPosVec.z}`);
  drawingModel.setAttribute("rotation", `${deg(euler.x)} ${deg(euler.y)} ${deg(euler.z)}`);

  const applyTexture = () => applyDrawingTexture(drawingModel, placementId, { skipStatus: true });
  drawingModel.addEventListener("model-loaded", applyTexture, { once: true });
  applyTexture();

  container.appendChild(drawingModel);
  targetEntity.appendChild(container);

  console.log("✅ Drawing placement instantiated on marker");
  return container;
}

function ensureScreenGhost(modelId) {
  if (screenGhost) {
    removeScreenGhost();
  }

  const scene = document.querySelector("a-scene");
  if (!scene || !scene.renderer) {
    console.error("Scene renderer not ready for ghost");
    pendingGhostRequest = { modelId };
    if (scene) {
      const retry = () => {
        scene.removeEventListener("renderstart", retry);
        const request = pendingGhostRequest;
        pendingGhostRequest = null;
        if (request) {
          ensureScreenGhost(request.modelId);
        }
      };
      scene.addEventListener("renderstart", retry, { once: true });
    }
    return null;
  }

  pendingGhostRequest = null;

  const dragKind = currentDragKind || (isDrawingMode ? "drawing" : "model");
  const slider = document.getElementById("scaleRange");
  const scale = slider ? parseFloat(slider.value) : 0.5;

  const ent = document.createElement("a-entity");
  ent.setAttribute("id", "drag-ghost");
  ent.setAttribute("data-drag-kind", dragKind);
  ent.setAttribute("position", "0 0 -1.5");
  ent.setAttribute("data-original-position", "0 0 -1.5");

  if (dragKind === "drawing") {
    const drawingData = localStorage.getItem("userDrawing");
    if (!drawingData) {
      console.warn("No drawing stored for ghost");
      return null;
    }

    const drawingModel = document.createElement("a-gltf-model");
    drawingModel.setAttribute("src", "#canvasModel");
    drawingModel.classList.add("canvas3d");
    drawingModel.setAttribute("data-target", "ghost");
    drawingModel.setAttribute("scale", `${scale} ${scale} ${scale}`);

    const applyTexture = () => applyDrawingTexture(drawingModel, "ghost", { skipStatus: true });
    drawingModel.addEventListener("model-loaded", applyTexture, { once: true });
    // Attempt immediate application in case model already loaded
    applyTexture();

    ent.appendChild(drawingModel);
  } else {
    if (!MODELS || MODELS.length === 0) {
      console.error("No models loaded yet");
      return null;
    }

    const model = MODELS.find(m => m.id === modelId) || MODELS[0];
    console.log("Creating ghost with model:", model.label, model.src);

    const modelEl = document.createElement("a-gltf-model");
    modelEl.setAttribute("src", model.src);
    modelEl.setAttribute("scale", `${scale} ${scale} ${scale}`);
    modelEl.setAttribute("animation-mixer", "");
    modelEl.addEventListener("model-loaded", () => {
      console.log("Ghost model loaded!");
    }, { once: true });

    ent.setAttribute("data-model-id", model.id);
    ent.appendChild(modelEl);
  }

  const cameraEl = document.querySelector('[camera]');
  if (cameraEl) {
    cameraEl.appendChild(ent);
    console.log("Ghost attached to CAMERA entity");
  } else {
    scene.appendChild(ent);
    console.log("Ghost attached to scene (camera not found)");
  }

  ent.object3D.visible = true;
  ent.object3D.updateMatrixWorld(true);
  screenGhost = ent;
  return screenGhost;
}

function removeScreenGhost() {
  if (screenGhost?.parentElement) {
    screenGhost.parentElement.removeChild(screenGhost);
    console.log("Screen ghost removed");
  }
  screenGhost = null;
}

// -------------------------
// 5) GLOBAL POINTER HANDLING
// -------------------------
let lastMoveTime = 0;

function handlePointerMove(e) {
  if (!dragging) return;
  e.preventDefault();
  e.stopPropagation();
  
  const now = Date.now();
  if (now - lastMoveTime < 16) return; // Throttle to ~60fps
  lastMoveTime = now;
  
  console.log("Moving pointer - dragging active");
  
  updateOverlayPosition(e.clientX, e.clientY);
  updateGhostPosition(e.clientX, e.clientY);
}

function handleTouchMove(e) {
  if (!dragging) return;
  e.preventDefault();
  e.stopPropagation();
  
  const touch = e.touches[0];
  if (!touch) return;
  
  console.log("Moving touch - dragging active");
  
  updateOverlayPosition(touch.clientX, touch.clientY);
  updateGhostPosition(touch.clientX, touch.clientY);
}

function updateGhostPosition(clientX, clientY) {
  const movingGhost = screenGhost;
  if (!movingGhost) {
    console.warn("No ghost to move");
    return;
  }

  const scene = document.querySelector("a-scene");
  if (!scene || !scene.camera || !scene.canvas) {
    console.warn("No scene or camera");
    return;
  }

  const camera = scene.camera;
  const rect = scene.canvas.getBoundingClientRect();
  
  // Normalize mouse coordinates
  const mouse = new AFRAME.THREE.Vector2();
  mouse.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  mouse.y = -((clientY - rect.top) / rect.height) * 2 + 1;

  // Since ghost is attached to camera, move it in camera-local space
  // Map screen position to local position in front of camera
  const localX = mouse.x * 0.8; // Scale to reasonable range
  const localY = mouse.y * 0.8;
  const localZ = -1.5; // Fixed distance from camera
  
  movingGhost.object3D.position.set(localX, localY, localZ);
  movingGhost.object3D.visible = true;
  movingGhost.object3D.updateMatrixWorld(true);
  
  console.log("Ghost moved to camera-local:", localX.toFixed(2), localY.toFixed(2), localZ);

  // For placement, we need world position
  const worldPos = new AFRAME.THREE.Vector3();
  movingGhost.object3D.getWorldPosition(worldPos);
  
  const worldQuat = new AFRAME.THREE.Quaternion();
  movingGhost.object3D.getWorldQuaternion(worldQuat);
  
  pendingPlacement = {
    worldPos,
    worldQuat,
    kind: currentDragKind || (isDrawingMode ? "drawing" : "model"),
    modelId: currentDragModelId || selectedModelId
  };
  if (!activeTargetEntity || !activeTargetEntity.object3D || !activeTargetEntity.object3D.visible) {
    const now = Date.now();
    if (now - lastNoMarkerNotice > 2000) {
      showPlacementAlert("No AR marker detected yet — keep scanning to place the model.", 1800);
      lastNoMarkerNotice = now;
    }
  }
  
  console.log("Ghost world pos:", worldPos.x.toFixed(2), worldPos.y.toFixed(2), worldPos.z.toFixed(2));
}

function handlePointerUp(e) {
  handleDragEnd();
}

function handleTouchEnd(e) {
  e.preventDefault();
  handleDragEnd();
}

async function handleDragEnd() {
  if (!dragging) return;
  
  dragging = false;
  console.log("Pointer up - attempting placement");
  finishOverlayDrag();

  if (pendingPlacement && activeTargetEntity && activeTargetEntity.object3D.visible) {
    // SUCCESS: Marker is detected - place object
    const markerIndex = Array.from(document.querySelectorAll("[mindar-image-target]"))
      .indexOf(activeTargetEntity);
    
    const slider = document.getElementById("scaleRange");
    const scale = slider ? parseFloat(slider.value) : 0.3;

    if (pendingPlacement.kind === "drawing") {
      console.log("Placing drawing on marker", markerIndex);
      const placed = instantiateDrawingPlacementOnMarker(
        activeTargetEntity,
        pendingPlacement.worldPos,
        pendingPlacement.worldQuat,
        scale
      );

      if (placed) {
        showPlacementAlert("Drawing placed successfully!", 2000);
        removeScreenGhost();
      }
    } else {
      const modelId = pendingPlacement.modelId || selectedModelId;
      console.log("Saving placement on marker", markerIndex, "model", modelId);
      
      const saved = await finalizePlacement(
        markerIndex, 
        modelId, 
        pendingPlacement.worldPos, 
        pendingPlacement.worldQuat, 
        scale
      );
      
      if (saved) {
        instantiatePlacementOnMarker(activeTargetEntity, saved);
        showPlacementAlert("Object placed successfully!", 2000);
        removeScreenGhost();
      }
    }
  } else {
    // FAILURE: No marker - animate back to original position
    console.log("No marker detected - returning object");
    showPlacementAlert("No AR marker detected! Object returned to preview", 3000);
    
    if (screenGhost) {
      // Animate back to preview position
      const originalPos = screenGhost.getAttribute("data-original-position") || "0 0 -0.8";
      
      screenGhost.setAttribute("animation", {
        property: "position",
        to: originalPos,
        dur: 400,
        easing: "easeOutQuad"
      });
      
      // Remove after animation
      setTimeout(() => {
        removeScreenGhost();
      }, 450);
    } else {
      removeScreenGhost();
    }
  }
  
  pendingPlacement = null;
  currentDragKind = null;
  currentDragModelId = null;

  if (statusSnapshot) {
    statusEl.innerHTML = statusSnapshot.html;
    if (statusSnapshot.background !== undefined) statusEl.style.background = statusSnapshot.background;
    statusSnapshot = null;
  }
}

// -------------------------
// 6) UI HELPERS
// -------------------------
function showPlacementAlert(text, ms = 2000) {
  let el = document.getElementById("placeAlert");
  if (!el) {
    el = document.createElement("div");
    el.id = "placeAlert";
    el.style.cssText = `
      position: fixed;
      top: 80px;
      left: 50%;
      transform: translateX(-50%);
      background: rgba(0, 0, 0, 0.9);
      color: white;
      padding: 15px 25px;
      border-radius: 12px;
      font-size: 15px;
      font-weight: 500;
      z-index: 10000;
      display: none;
      text-align: center;
      max-width: 85%;
      box-shadow: 0 4px 12px rgba(0,0,0,0.4);
      white-space: pre-line;
    `;
    document.body.appendChild(el);
  }
  
  el.textContent = text;
  el.style.display = "block";
  
  clearTimeout(el._hideTimeout);
  el._hideTimeout = setTimeout(() => { 
    el.style.display = "none"; 
  }, ms);
}

// Scale slider live preview
const scaleRange = document.getElementById("scaleRange");
const scaleValueEl = document.getElementById("scaleValue");
if (scaleRange) {
  scaleRange.addEventListener("input", () => {
    const v = parseFloat(scaleRange.value);
    if (scaleValueEl) scaleValueEl.textContent = v.toFixed(2);
    if (screenGhost) {
      const g = screenGhost.querySelector("a-gltf-model");
      if (g) {
        g.setAttribute("scale", `${v} ${v} ${v}`);
        console.log("📏 Scale updated:", v);
      }
    }
  });
}

// Bootstrap
loadModelsManifest().then(() => {
  determineContentMode();
  refreshOverlayDisplay();
  console.log("Initialization complete");
  console.log("Mode:", isDrawingMode ? "Drawing" : "Model");
  console.log("Selected:", selectedModelId);
  console.log("Models loaded:", MODELS.length);
});