// models-page.js - improved mobile-first card UI with inline 3D previews
(async function(){
  const IS_IOS = /iP(ad|hone|od)/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  let MODELS = [];
  try {
    const res = await fetch('/api/models.json');
    if (res.ok) MODELS = await res.json();
  } catch (e) {
    console.warn('Could not load /api/models.json', e);
  }

  const list = document.getElementById('modelList');
  if (!list) return;
  list.innerHTML = '';

  // (debug banner removed)

  // lazy-load model-viewer script once (skip if we're not going to use it)
  const loadModelViewer = () => {
    if (window.customElements && customElements.get('model-viewer')) return Promise.resolve(true);
    return new Promise((res, rej) => {
      const existing = document.querySelector('script[data-model-viewer]');
      const scriptEl = existing || document.createElement('script');
      scriptEl.type = 'module';
      scriptEl.src = '/vendor/model-viewer.min.js';
      scriptEl.dataset.modelViewer = 'true';
      scriptEl.onload = () => res(true);
      scriptEl.onerror = () => rej(new Error('model-viewer failed to load'));
      if (!existing) document.head.appendChild(scriptEl);
    });
  };

  const makePoster = (label = '3D Model') => {
    const text = (label.length > 22 ? label.slice(0, 19) + '…' : label).replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const svg = `<?xml version="1.0" encoding="UTF-8"?>
      <svg xmlns="http://www.w3.org/2000/svg" width="600" height="400">
        <defs>
          <linearGradient id="grad" x1="0" x2="1" y1="0" y2="1">
            <stop offset="0%" stop-color="#475569"/>
            <stop offset="100%" stop-color="#1e293b"/>
          </linearGradient>
        </defs>
        <rect width="600" height="400" fill="url(#grad)" rx="38"/>
        <g fill="#e2e8f0" font-family="'Inter', 'SF Pro', -apple-system, BlinkMacSystemFont, sans-serif" text-anchor="middle">
          <text x="300" y="210" font-size="48" font-weight="700">${text}</text>
          <text x="300" y="270" font-size="26" fill="#94a3b8">Tap to load preview</text>
        </g>
      </svg>`;
    return `data:image/svg+xml,${encodeURIComponent(svg)}`;
  };

  // show empty state if no models
  if (!MODELS.length) {
    const empty = document.createElement('div');
    empty.textContent = 'No models found. Add GLTF/GLB under /public/models or check /api/models.json';
    empty.style.padding = '18px';
    empty.style.background = '#fff';
    empty.style.borderRadius = '12px';
    list.appendChild(empty);
  }

  // render cards
  for (const m of MODELS) {
    const card = document.createElement('div');
    card.className = 'model-card';

    const thumb = document.createElement('div');
    thumb.className = 'model-thumb';

  // render a static poster thumbnail (no WebGL context needed on the list view)
  const posterUrl = makePoster(m.label || m.id);
  const posterImg = document.createElement('img');
  posterImg.src = posterUrl;
  posterImg.alt = (m.label || m.id) + ' preview';
  posterImg.loading = 'lazy';
  posterImg.style.width = '100%';
  posterImg.style.height = '100%';
  posterImg.style.objectFit = 'cover';
  posterImg.style.display = 'block';
  posterImg.style.borderRadius = '12px';
  posterImg.style.background = '#182031';
  thumb.appendChild(posterImg);

    const info = document.createElement('div');
    info.className = 'model-info';
    const title = document.createElement('div');
    title.className = 'model-title';
    title.textContent = m.label || m.id;
    const meta = document.createElement('div');
    meta.className = 'model-meta';
    meta.textContent = m.id;
    info.appendChild(title);
    info.appendChild(meta);

    const actions = document.createElement('div');
    actions.className = 'model-actions';

    const toggle = document.createElement('button');
    toggle.className = 'toggle-btn';
    toggle.setAttribute('aria-pressed', 'false');
    toggle.title = 'Select this model';
    toggle.textContent = '✓';
    toggle.addEventListener('click', () => {
      // visually show selection
      document.querySelectorAll('.model-card').forEach(c => c.classList.remove('selected'));
      card.classList.add('selected');
      // persist selection
      localStorage.setItem('selectedModel', JSON.stringify(m));
      try { localStorage.removeItem('preferDrawing'); } catch (err) {}
      const summary = document.getElementById('selectedSummary');
      if (summary) summary.textContent = 'Selected: ' + (m.label || m.id);
    });

    const previewBtn = document.createElement('button');
    previewBtn.className = 'btn btn-secondary';
    previewBtn.textContent = IS_IOS ? 'View details' : 'Preview';
    previewBtn.addEventListener('click', async () => {
      if (!window.customElements?.get('model-viewer')) {
        try {
          await loadModelViewer();
        } catch (err) {
          console.warn('model-viewer unavailable for preview', err);
          alert('3D preview is not available on this device.');
          return;
        }
      }
      openPreviewModal(m);
    });

  actions.appendChild(toggle);
    actions.appendChild(previewBtn);

    card.appendChild(thumb);
    card.appendChild(info);
    card.appendChild(actions);
    list.appendChild(card);
  }

  // top pill toggle group removed; selection is handled per-card

  // restore any previous selection (per-card toggle will reflect this)
  try {
    const prev = JSON.parse(localStorage.getItem('selectedModel') || 'null');
    if (prev) {
      const matched = Array.from(document.querySelectorAll('.model-card')).find(c => c.querySelector('.model-title').textContent === (prev.label || prev.id));
      if (matched) matched.classList.add('selected');
      const summary = document.getElementById('selectedSummary');
      if (summary) summary.textContent = prev ? 'Selected: ' + (prev.label || prev.id) : 'No model selected';
    }
  } catch(e){}

  // preview modal
  const modal = document.createElement('div'); modal.className = 'modal'; modal.id = 'previewModal';
  const content = document.createElement('div'); content.className = 'modal-content';
  const close = document.createElement('button'); close.className = 'modal-close'; close.textContent = '×';
  const cleanupModal = () => {
    previewHolder.innerHTML = '';
  };
  close.addEventListener('click', () => {
    modal.classList.remove('active');
    cleanupModal();
  });
  const previewHolder = document.createElement('div'); previewHolder.id = 'preview3d';
  content.appendChild(close);
  content.appendChild(previewHolder);
  modal.appendChild(content);
  document.body.appendChild(modal);

  function openPreviewModal(model){
    previewHolder.innerHTML = '';
    if (!window.customElements?.get('model-viewer')) {
      const fallback = document.createElement('div');
      fallback.style.padding = '24px';
      fallback.style.textAlign = 'center';
      fallback.textContent = 'Preview not supported on this device.';
      previewHolder.appendChild(fallback);
    } else {
      const mv = document.createElement('model-viewer');
      mv.setAttribute('src', model.src);
      mv.setAttribute('alt', model.label || model.id);
      mv.setAttribute('camera-controls', '');
      mv.setAttribute('auto-rotate', '');
      mv.setAttribute('interaction-prompt', 'none');
      mv.setAttribute('reveal', IS_IOS ? 'interaction' : 'auto');
      mv.style.width = '100%'; mv.style.height = '100%';
      previewHolder.appendChild(mv);
    }
    modal.classList.add('active');
    // allow clicking backdrop to close
    modal.addEventListener('click', function onBackdrop(e) {
      if (e.target === modal) {
        modal.classList.remove('active');
        cleanupModal();
        modal.removeEventListener('click', onBackdrop);
      }
    });
  }

  document.getElementById('goToArBtn').addEventListener('click', () => {
    const sel = localStorage.getItem('selectedModel');
    if (!sel) {
      alert('Please select a model first.');
      return;
    }
    window.location.href = '/ar-view';
  });

})();
