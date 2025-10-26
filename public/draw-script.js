// Canvas setup
const canvas = document.getElementById("drawingCanvas");
const ctx = canvas.getContext("2d");

// Drawing settings
ctx.lineCap = "round";
ctx.lineJoin = "round";
ctx.lineWidth = 5;
ctx.strokeStyle = "#000000";

// Initialize with white background
ctx.fillStyle = "#ffffff";
ctx.fillRect(0, 0, canvas.width, canvas.height);

// Drawing state
let isDrawing = false;
let lastX = 0;
let lastY = 0;

// Get coordinates helper
function getCoordinates(e) {
  const rect = canvas.getBoundingClientRect();
  const clientX = e.clientX || (e.touches && e.touches[0].clientX);
  const clientY = e.clientY || (e.touches && e.touches[0].clientY);
  return {
    x: (clientX - rect.left) * (canvas.width / rect.width),
    y: (clientY - rect.top) * (canvas.height / rect.height),
  };
}

// Start drawing
function startDrawing(e) {
  e.preventDefault();
  isDrawing = true;
  const coords = getCoordinates(e);
  lastX = coords.x;
  lastY = coords.y;
}

// Draw
function draw(e) {
  e.preventDefault();
  if (!isDrawing) return;

  const coords = getCoordinates(e);
  ctx.beginPath();
  ctx.moveTo(lastX, lastY);
  ctx.lineTo(coords.x, coords.y);
  ctx.stroke();

  lastX = coords.x;
  lastY = coords.y;
}

// Stop drawing
function stopDrawing(e) {
  e.preventDefault();
  isDrawing = false;
}

// Mouse events
canvas.addEventListener("mousedown", startDrawing);
canvas.addEventListener("mousemove", draw);
canvas.addEventListener("mouseup", stopDrawing);
canvas.addEventListener("mouseleave", stopDrawing);

// Touch events
canvas.addEventListener("touchstart", startDrawing);
canvas.addEventListener("touchmove", draw);
canvas.addEventListener("touchend", stopDrawing);
canvas.addEventListener("touchcancel", stopDrawing);

// Color picker
const colorBtns = document.querySelectorAll(".color-btn");
colorBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    // Remove active class from all
    colorBtns.forEach((b) => b.classList.remove("active"));
    // Add active to clicked
    btn.classList.add("active");
    // Set stroke color
    ctx.strokeStyle = btn.dataset.color;
  });
});

// Clear button
document.getElementById("clearBtn").addEventListener("click", () => {
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
});

// Preview 3D button
document.getElementById("previewBtn").addEventListener("click", () => {
  // Save drawing to localStorage
  const drawingData = canvas.toDataURL("image/png");
  localStorage.setItem("userDrawing", drawingData);

  // Show modal
  openPreview();
});

// View in AR button
document.getElementById("viewARBtn").addEventListener("click", () => {
  // Save drawing to localStorage
  const drawingData = canvas.toDataURL("image/png");
  localStorage.setItem("userDrawing", drawingData);
  // Mark that the user prefers the drawing for AR (so overlay shows it)
  try { localStorage.setItem('preferDrawing', 'true'); } catch (e) {}
  // Navigate to AR page (Astro route)
  window.location.href = '/ar-view';
});

// Preview modal functions
function openPreview() {
  const modal = document.getElementById("previewModal");
  modal.classList.add("active");

  // Wait for A-Frame scene to load
  setTimeout(() => {
    applyTextureToPreview();
  }, 1000);
}

function closePreview() {
  const modal = document.getElementById("previewModal");
  modal.classList.remove("active");
}

function applyTextureToPreview() {
  const drawingData = localStorage.getItem("userDrawing");
  if (!drawingData) {
    console.log("No drawing to preview");
    return;
  }

  const previewCanvas = document.getElementById("previewCanvas");
  if (!previewCanvas) {
    console.error("Preview canvas element not found");
    return;
  }

  // Wait for model to load
  const applyTexture = () => {
    const mesh = previewCanvas.getObject3D("mesh");
    if (!mesh) {
      console.log("Mesh not loaded yet, waiting...");
      setTimeout(applyTexture, 500);
      return;
    }

    console.log("Applying texture to preview...");

    // Find FrontMaterial
    mesh.traverse((child) => {
      if (child.isMesh && child.material) {
        if (Array.isArray(child.material)) {
          child.material.forEach((mat) => {
            if (mat.name === "FrontMaterial") {
              applyTextureToMaterial(mat);
            }
          });
        } else if (child.material.name === "FrontMaterial") {
          applyTextureToMaterial(child.material);
        }
      }
    });
  };

  function applyTextureToMaterial(material) {
    console.log("Applying texture to FrontMaterial in preview");

    // Create texture canvas matching the 3D canvas aspect ratio (1.5:1)
    const textureCanvas = document.createElement("canvas");
    textureCanvas.width = 1536; // 1.5 ratio
    textureCanvas.height = 1024;
    const ctx = textureCanvas.getContext("2d");

    // White background
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, textureCanvas.width, textureCanvas.height);

    // Load user drawing
    const img = new Image();
    img.onload = () => {
      // The drawing should take up about 70% of the texture (leaving room for frame)
      const scale = 0.35;
      const drawWidth = textureCanvas.width * scale;
      const drawHeight = textureCanvas.height * scale;

      // Center the drawing
      const offsetX = (textureCanvas.width - drawWidth) / 2;
      const offsetY = (textureCanvas.height - drawHeight) / 2;

      console.log(
        "Drawing image loaded, dimensions:",
        img.width,
        "x",
        img.height
      );
      console.log("Calculated draw size:", drawWidth, "x", drawHeight);
      console.log("Offset position:", offsetX, ",", offsetY);

      ctx.drawImage(img, offsetX, offsetY, drawWidth, drawHeight);

  // Create Three.js texture (use AFRAME.THREE to match scene's three instance)
  const texture = new AFRAME.THREE.CanvasTexture(textureCanvas);
  texture.needsUpdate = true;
  texture.encoding = AFRAME.THREE.sRGBEncoding;

      // Apply to material
      material.map = texture;
      material.needsUpdate = true;

      console.log("Preview texture applied successfully!");
    };

    img.src = drawingData;
  }

  // Start the process
  setTimeout(applyTexture, 500);
}

window.openPreview = openPreview;
window.closePreview = closePreview;

// Wire the close button via JS too (redundant but robust)
document.querySelector('.modal-close')?.addEventListener('click', () => {
  window.closePreview();
});

// Optional: click outside the modal-content or press Esc to close
document.getElementById('previewModal')?.addEventListener('click', (e) => {
  if (e.target?.id === 'previewModal') window.closePreview();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') window.closePreview();
});

console.log("Drawing page loaded");
