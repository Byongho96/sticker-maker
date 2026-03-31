import { dom } from './dom.js';
import { SEGMENT_OVERLAY_RGBA } from './config.js';
import { setCanvasPixels, setHidden } from './utils.js';

export function syncStrokeInputs() {
    dom.colorHex.textContent = dom.strokeColor.value.toUpperCase();
    dom.strokeNum.value = dom.strokeRange.value;
}

export function setModeUI(mode) {
    dom.segmentTab.classList.toggle('active', mode === 'segment');
    dom.strokeTab.classList.toggle('active', mode === 'stroke');
    setHidden(dom.segmentCard, mode !== 'segment');
    setHidden(dom.strokeCard, mode !== 'stroke');
}

export function showLoadedImage({ previewUrl, fileName, width, height, naturalWidth, naturalHeight, scaled }) {
    if (previewUrl) {
        dom.originalThumb.src = previewUrl;
    }
    dom.fileName.textContent = fileName;
    dom.dimensions.textContent = scaled
        ? `${width} × ${height}px (원본 ${naturalWidth}×${naturalHeight} → 축소)`
        : `${width} × ${height}px`;

    setHidden(dom.dropZone, true);
    setHidden(dom.imageInfo, false);
    setHidden(dom.resultCard, true);
    setHidden(dom.overlayCanvas, true);
}

export function resetWorkspaceUI() {
    setHidden(dom.dropZone, false);
    setHidden(dom.imageInfo, true);
    setHidden(dom.strokeCard, true);
    setHidden(dom.segmentCard, true);
    setHidden(dom.resultCard, true);
    setHidden(dom.overlayCanvas, true);
    dom.downloadBtn.disabled = true;
    dom.fileInput.value = '';
}

export function refreshSourceInfo(source, fileName) {
    if (!source.pixels) {
        return;
    }

    const pixels = new Uint8ClampedArray(source.pixels);
    const canvas = document.createElement('canvas');
    setCanvasPixels(canvas, pixels, source.width, source.height);

    dom.originalThumb.src = canvas.toDataURL('image/png');
    dom.fileName.textContent = fileName;
    dom.dimensions.textContent = `${source.width} × ${source.height}px`;
}

export function renderSourceImage(source) {
    if (!source.pixels) {
        return;
    }

    setCanvasPixels(dom.resultCanvas, new Uint8ClampedArray(source.pixels), source.width, source.height);
}

export function configureOverlay(width, height, visible) {
    dom.overlayCanvas.width = width;
    dom.overlayCanvas.height = height;
    setHidden(dom.overlayCanvas, !visible);
}

export function drawSegmentOverlay({ mask, points, labels, width, height }) {
    const context = dom.overlayCanvas.getContext('2d');
    context.clearRect(0, 0, width, height);

    if (mask && mask.length === width * height) {
        const imageData = context.createImageData(width, height);
        const data = imageData.data;

        for (let index = 0; index < mask.length; index += 1) {
            if (!mask[index]) {
                continue;
            }

            const offset = index * 4;
            data[offset] = SEGMENT_OVERLAY_RGBA[0];
            data[offset + 1] = SEGMENT_OVERLAY_RGBA[1];
            data[offset + 2] = SEGMENT_OVERLAY_RGBA[2];
            data[offset + 3] = SEGMENT_OVERLAY_RGBA[3];
        }

        context.putImageData(imageData, 0, 0);
    }

    const markerRadius = Math.max(4, Math.min(width, height) * 0.008);
    const borderWidth = Math.max(1.5, markerRadius * 0.4);

    points.forEach((point, index) => {
        context.beginPath();
        context.arc(point.x, point.y, markerRadius, 0, Math.PI * 2);
        context.fillStyle = labels[index] === 1 ? '#22c55e' : '#ef4444';
        context.fill();
        context.strokeStyle = '#ffffff';
        context.lineWidth = borderWidth;
        context.stroke();
    });
}

export function setSegmentStatus(type, text, progress = null) {
    const icons = {
        loading: '⌛',
        encoding: '🔍',
        ready: '✅',
        error: '❌',
    };

    dom.segmentStatusIcon.textContent = icons[type] ?? '';
    dom.segmentStatusText.textContent = text;

    if (progress === null) {
        setHidden(dom.samProgressBar, true);
        return;
    }

    setHidden(dom.samProgressBar, false);
    dom.samProgressFill.style.width = `${progress}%`;
}

export function showSegmentWorkspace(source, hasMask) {
    renderSourceImage(source);
    configureOverlay(source.width, source.height, true);
    setHidden(dom.resultCard, false);
    dom.resultDims.textContent = `${source.width} × ${source.height}px`;
    dom.processTime.textContent = '';
    dom.downloadBtn.disabled = true;
    dom.applySegmentBtn.disabled = !hasMask;
    setHidden(dom.segmentInteractive, false);
}

export function setResultMeta(timeText, dimensionText) {
    dom.processTime.textContent = timeText;
    dom.resultDims.textContent = dimensionText;
    setHidden(dom.resultCard, false);
}

export function showLoading(text) {
    dom.loadingText.textContent = text;
    setHidden(dom.loadingOverlay, false);
}

export function hideLoading() {
    setHidden(dom.loadingOverlay, true);
}