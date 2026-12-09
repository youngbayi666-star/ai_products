(() => {
  'use strict';
  const params = new URLSearchParams(location.search);
  if (params.has('payding_device_view')) {
    document.documentElement.classList.add('device-embedded');
    let gesture = null, suppressClick = false;
    const touchIndicator = document.createElement('span');
    touchIndicator.className = 'device-touch-indicator';
    touchIndicator.setAttribute('aria-hidden', 'true');
    const showTouch = event => {
      touchIndicator.style.left = event.clientX + 'px';
      touchIndicator.style.top = event.clientY + 'px';
      touchIndicator.classList.add('visible');
    };
    document.addEventListener('pointerdown', event => {
      if (event.pointerType !== 'mouse' || event.button !== 0) return;
      (document.querySelector('dialog[open]') || document.body).appendChild(touchIndicator);
      showTouch(event);
      if (event.target.closest('input,textarea,select,[contenteditable],.navigation,.ob-footer,[data-copyable]')) return;
      let scroller = event.target.closest('dialog[open]') || document.scrollingElement;
      gesture = { x:event.clientX, y:event.clientY, lastY:event.clientY, scroller, dragging:false };
      suppressClick = false;
    });
    document.addEventListener('pointermove', event => {
      if (event.pointerType === 'mouse' && touchIndicator.classList.contains('visible')) showTouch(event);
      if (!gesture || event.pointerType !== 'mouse') return;
      if (!gesture.dragging && Math.abs(event.clientY - gesture.y) > 6) { gesture.dragging = true; document.documentElement.classList.add('device-dragging'); window.getSelection()?.removeAllRanges(); }
      if (gesture.dragging) {
        gesture.scroller.scrollTop -= event.clientY - gesture.lastY;
        gesture.lastY = event.clientY;
        event.preventDefault();
      }
    });
    const hideTouch = () => { touchIndicator.classList.remove('visible'); document.documentElement.classList.remove('device-dragging'); };
    document.addEventListener('pointerup', () => { if (gesture?.dragging) suppressClick = true; gesture = null; hideTouch(); });
    document.addEventListener('pointercancel', () => { gesture = null; hideTouch(); });
    window.addEventListener('blur', () => { gesture = null; hideTouch(); });
    document.addEventListener('pointerout', event => { if (!event.relatedTarget) { gesture = null; hideTouch(); } });
    document.addEventListener('dragstart', event => { if (!event.target.closest('input,textarea,[contenteditable]')) event.preventDefault(); });
    document.addEventListener('click', event => { if (suppressClick) { event.preventDefault(); event.stopImmediatePropagation(); suppressClick = false; } }, true);
    return;
  }
  const forcePreview = params.get('device') === 'iphone';

  // Input capability and device type both matter: a touch tablet stays in the
  // native layout even when it has a wide viewport or an attached keyboard.
  const desktop = matchMedia('(hover: hover) and (pointer: fine)');
  const portable = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  let stage, frame, syncing = false;

  function resize() {
    if (!stage) return;
    const scale = Math.max(0.1, Math.min(1, (innerWidth - 32) / 418, (innerHeight - 32) / 890));
    stage.style.setProperty('--device-scale', String(scale));
    stage.style.width = (418 * scale) + 'px';
    stage.style.height = (890 * scale) + 'px';
  }
  function syncToFrame() {
    if (!frame || syncing) return;
    try { if (frame.contentWindow.location.hash !== location.hash) frame.contentWindow.location.hash = location.hash || '#home'; } catch (_) { /* Local-file browsers may restrict frame access. */ }
  }
  function connectFrame() {
    try {
      const inner = frame.contentWindow;
      inner.addEventListener('hashchange', () => {
        if (!document.body.classList.contains('device-host')) return;
        syncing = true;
        history.replaceState(history.state, '', location.pathname + location.search + inner.location.hash);
        syncing = false;
      });
    } catch (_) { /* The embedded app remains usable without parent route sync. */ }
  }
  function mount() {
    if (!stage) {
      stage = document.createElement('div');
      stage.className = 'device-stage';
      stage.innerHTML = `<div class="device-shell" aria-label="iPhone 预览"><div class="device-screen"><div class="device-status" aria-hidden="true"><span>9:41</span><i class="device-island"></i><span class="device-indicators"><svg viewBox="0 0 18 12"><path d="M1 11V9h2v2zm4 0V7h2v4zm4 0V4h2v7zm4 0V1h3v10z"/></svg><svg viewBox="0 0 16 12"><path d="M8 11 4.8 7.6a4.6 4.6 0 0 1 6.4 0L8 11zm-4-4.5L2.2 4.7a8.3 8.3 0 0 1 11.6 0L12 6.5a5.8 5.8 0 0 0-8 0zM1.4 3.9 0 2.5a11.5 11.5 0 0 1 16 0l-1.4 1.4a9.5 9.5 0 0 0-13.2 0z"/></svg><i class="device-battery"></i></span></div><iframe class="device-app" title="PayDing 手机页面"></iframe><div class="device-home" aria-hidden="true"><i></i></div></div></div>`;
      document.body.appendChild(stage);
      frame = stage.querySelector('iframe');
      frame.addEventListener('load', connectFrame);
      const url = new URL(location.href);
      url.searchParams.set('payding_device_view', '1');
      frame.src = url.href;
    }
    document.body.classList.add('device-host');
    resize();
    syncToFrame();
  }
  function refreshMode() {
    if (forcePreview || !portable) mount();
    else document.body.classList.remove('device-host');
  }
  desktop.addEventListener('change', refreshMode);
  window.addEventListener('resize', resize);
  window.addEventListener('hashchange', syncToFrame);
  refreshMode();
})();
