import { ENDPOINTS, PDFJS_PATHS, PDF_LIMITS } from './config.js';
import { WEB_COPY } from './copy.es.js';
import { getToken } from './api.js';
import { escapeHtml } from './dom.js';

let pdfJsPromise = null;

async function getPdfJs() {
  if (!pdfJsPromise) {
    pdfJsPromise = import(PDFJS_PATHS.module).then((lib) => {
      lib.GlobalWorkerOptions.workerSrc = PDFJS_PATHS.worker;
      return lib;
    });
  }
  return pdfJsPromise;
}

export function createPdfViewer({ getAccountData }) {
  let currentBlobUrl = null;
  let activePdfDoc = null;
  let renderGeneration = 0;

  const getEls = () => ({
    wrap: document.getElementById('pdfPreviewWrap'),
    pagesContainer: document.getElementById('pdfPagesContainer'),
    textWrap: document.getElementById('cvTextFallbackWrap'),
    textPre: document.getElementById('cvTextFallbackContent'),
    btn: document.getElementById('togglePdfPreviewBtn'),
    dlLink: document.getElementById('pdfDownloadLink')
  });

  function destroyActiveDoc() {
    if (activePdfDoc) {
      activePdfDoc.destroy?.().catch(() => {});
      activePdfDoc = null;
    }
  }

  function closeModal() {
    const { wrap, btn } = getEls();
    if (!wrap || wrap.classList.contains('hidden')) return;
    renderGeneration += 1;
    destroyActiveDoc();
    wrap.classList.add('hidden');
    document.body.classList.remove('modal-open');
    if (btn) {
      btn.textContent = getAccountData()?.hasPdf ? WEB_COPY.cv.viewPdf : WEB_COPY.cv.viewCv;
    }
  }

  function revokeBlob() {
    destroyActiveDoc();
    if (currentBlobUrl) {
      URL.revokeObjectURL(currentBlobUrl);
      currentBlobUrl = null;
    }
  }

  async function renderPagesIntoContainer(blob, pagesContainer, myGen) {
    const pdfjsLib = await getPdfJs();
    const data = await blob.arrayBuffer();
    const pdfDoc = await pdfjsLib.getDocument({ data }).promise;
    activePdfDoc = pdfDoc;
    if (myGen !== renderGeneration) {
      destroyActiveDoc();
      return;
    }

    pagesContainer.innerHTML = '';
    const targetWidth = Math.min(
      PDF_LIMITS.targetRenderWidth,
      Math.max(PDF_LIMITS.minRenderWidth, window.innerWidth - PDF_LIMITS.viewportMargin)
    );
    const dpr = window.devicePixelRatio || 1;

    try {
      for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
        if (myGen !== renderGeneration) break;
        const page = await pdfDoc.getPage(pageNum);
        const unscaled = page.getViewport({ scale: 1 });
        const scale = targetWidth / unscaled.width;
        const viewport = page.getViewport({ scale: scale * dpr });

        const canvas = document.createElement('canvas');
        canvas.className = 'pdf-page-canvas';
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);

        const ctx = canvas.getContext('2d');
        pagesContainer.appendChild(canvas);
        await page.render({ canvasContext: ctx, viewport }).promise;
      }
    } finally {
      if (myGen === renderGeneration) {
        destroyActiveDoc();
      }
    }
  }

  async function openPreview(forceOpen = false) {
    const { wrap, pagesContainer, textWrap, textPre, btn, dlLink } = getEls();
    if (!wrap || !pagesContainer || !btn) return;

    const isOpen = !wrap.classList.contains('hidden');
    if (isOpen && !forceOpen) {
      closeModal();
      return;
    }

    const accountData = getAccountData();
    const myGen = ++renderGeneration;

    if (accountData?.hasPdf) {
      wrap.classList.remove('hidden');
      document.body.classList.add('modal-open');
      pagesContainer.classList.remove('hidden');
      textWrap?.classList.add('hidden');
      pagesContainer.innerHTML = `<div class="row small pdf-loading"><span class="spinner"></span><span>${escapeHtml(WEB_COPY.common.loading)}</span></div>`;

      try {
        const res = await fetch(ENDPOINTS.profileCvFile, {
          headers: { Authorization: `Bearer ${getToken()}` }
        });
        if (!res.ok) throw new Error(WEB_COPY.cv.loadPdfError);

        const blob = await res.blob();
        if (myGen !== renderGeneration) return;

        revokeBlob();
        currentBlobUrl = URL.createObjectURL(blob);
        if (dlLink) {
          dlLink.href = currentBlobUrl;
          dlLink.download = accountData.cvFileName || WEB_COPY.common.defaultPdfName;
          dlLink.classList.remove('hidden');
        }

        await renderPagesIntoContainer(blob, pagesContainer, myGen);
        return;
      } catch (err) {
        if (myGen === renderGeneration) {
          pagesContainer.innerHTML = `<div class="notice err">${escapeHtml(err.message || WEB_COPY.cv.loadPdfError)}</div>`;
        }
        return;
      }
    }

    if (textWrap && textPre) {
      pagesContainer.classList.add('hidden');
      dlLink?.classList.add('hidden');
      textPre.textContent = accountData?.cvRawText || WEB_COPY.cv.noExtractedText;
      textWrap.classList.remove('hidden');
      wrap.classList.remove('hidden');
      document.body.classList.add('modal-open');
    }
  }

  function bindEvents() {
    document.getElementById('togglePdfPreviewBtn')?.addEventListener('click', () => openPreview(true));
    document.getElementById('closePdfModalBtn')?.addEventListener('click', closeModal);
    document.getElementById('pdfPreviewWrap')?.addEventListener('click', (e) => {
      if (e.target.id === 'pdfPreviewWrap' || e.target.id === 'pdfPagesContainer') {
        closeModal();
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeModal();
    });
    window.addEventListener('pagehide', revokeBlob);
  }

  return { bindEvents, openPreview, closeModal };
}
