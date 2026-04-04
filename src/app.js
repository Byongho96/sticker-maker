import { MAX_DIMENSION } from './config.js';
import { dom } from './dom.js';
import { state } from './state.js';
import { activateSegmentMode, applySegment, disposeSegmentState, handleSegmentCanvasClick, resetSegmentForNewImage, resetSegmentPrompts } from './segment.js';
import { applyStroke, cleanupStrokeWorker, resetStrokeBase, setStrokeBaseFromSource } from './stroke.js';
import { clamp, getBaseName, loadFileAsImage, resizeImageToLimit, revokeObjectUrl, setHidden } from './utils.js';
import { hideLoading, refreshSourceInfo, resetWorkspaceUI, setModeUI, syncStrokeInputs, showLoadedImage } from './ui.js';

function attachGlobalDnD() {
    ['dragenter', 'dragover'].forEach((eventName) => {
        document.addEventListener(eventName, (event) => {
            event.preventDefault();
            dom.dropZone.classList.add('drag-over');
        });
    });

    ['dragleave', 'drop'].forEach((eventName) => {
        document.addEventListener(eventName, (event) => {
            event.preventDefault();
            dom.dropZone.classList.remove('drag-over');
        });
    });

    document.addEventListener('drop', (event) => {
        const [file] = event.dataTransfer.files;
        if (file) {
            void handleFile(file);
        }
    });
}

function attachClipboardPaste() {
    document.addEventListener('paste', (event) => {
        const items = event.clipboardData?.items ?? [];
        for (const item of items) {
            if (!item.type.startsWith('image/')) {
                continue;
            }

            const file = item.getAsFile();
            if (file) {
                void handleFile(file);
            }
            break;
        }
    });
}

function attachUiEvents() {
    dom.dropZone.addEventListener('click', () => dom.fileInput.click());
    dom.fileInput.addEventListener('change', () => {
        const [file] = dom.fileInput.files;
        if (file) {
            void handleFile(file);
        }
    });

    dom.strokeRange.addEventListener('input', () => {
        dom.strokeNum.value = dom.strokeRange.value;
    });

    dom.strokeNum.addEventListener('input', () => {
        const value = clamp(Number.parseInt(dom.strokeNum.value, 10) || 1, 1, 200);
        dom.strokeNum.value = String(value);
        dom.strokeRange.value = String(value);
    });

    dom.strokeColor.addEventListener('input', syncStrokeInputs);
    dom.segmentTab.addEventListener('click', () => void switchMode('segment'));
    dom.strokeTab.addEventListener('click', () => void switchMode('stroke'));
    dom.removeBtn.addEventListener('click', resetAll);
    dom.applyBtn.addEventListener('click', async () => {
        await applyStroke();
        refreshSourceInfo(state.source, state.source.fileName);
    });
    dom.applySegmentBtn.addEventListener('click', async () => {
        await applySegment();
        refreshSourceInfo(state.source, state.source.fileName);
    });
    dom.resetPointsBtn.addEventListener('click', resetSegmentPrompts);
    dom.downloadBtn.addEventListener('click', downloadResult);
    dom.overlayCanvas.addEventListener('click', handleSegmentCanvasClick);
}

async function switchMode(mode) {
    const previousMode = state.currentMode;
    state.currentMode = mode;
    setModeUI(mode);

    if (!state.source.pixels) {
        setHidden(dom.strokeCard, true);
        setHidden(dom.segmentCard, true);
        return;
    }

    if (mode === 'segment') {
        await activateSegmentMode();
        return;
    }

    if (mode === 'stroke' && (previousMode !== 'stroke' || !state.strokeBase.pixels)) {
        setStrokeBaseFromSource();
    }

    setHidden(dom.overlayCanvas, true);
}

async function handleFile(file) {
    if (!file.type.startsWith('image/')) {
        alert('이미지 파일만 지원합니다.');
        return;
    }

    try {
        const image = await loadFileAsImage(file);
        const resized = resizeImageToLimit(image, MAX_DIMENSION);

        cleanupStrokeWorker();
        resetStrokeBase();
        resetSegmentForNewImage();
        revokeObjectUrl(state.source.downloadUrl);

        state.source.pixels = resized.pixels;
        state.source.width = resized.width;
        state.source.height = resized.height;
        state.source.fileName = file.name;
        state.source.downloadUrl = null;

        state.original.pixels = resized.pixels.slice();
        state.original.width = resized.width;
        state.original.height = resized.height;
        state.original.fileName = file.name;

        showLoadedImage({
            previewUrl: resized.canvas.toDataURL('image/png'),
            fileName: file.name,
            width: resized.width,
            height: resized.height,
            naturalWidth: image.naturalWidth,
            naturalHeight: image.naturalHeight,
            scaled: resized.scaled,
        });

        await switchMode(state.currentMode);
    } catch (error) {
        alert(error.message);
    }
}

function downloadResult() {
    if (!state.source.downloadUrl) {
        return;
    }

    const baseName = getBaseName(state.source.fileName);
    const suffix = state.currentMode === 'stroke'
        ? `${dom.strokeColor.value.replace('#', '').toUpperCase()}_${dom.strokeNum.value}px`
        : 'segment';

    const link = document.createElement('a');
    link.href = state.source.downloadUrl;
    link.download = `${baseName}_${suffix}.png`;
    link.click();
}

function resetAll() {
    cleanupStrokeWorker();
    resetStrokeBase();
    disposeSegmentState();
    revokeObjectUrl(state.source.downloadUrl);

    if (!state.original.pixels) {
        state.source.pixels = null;
        state.source.width = 0;
        state.source.height = 0;
        state.source.fileName = '';
        state.source.downloadUrl = null;
        hideLoading();
        resetWorkspaceUI();
        return;
    }

    state.source.pixels = state.original.pixels.slice();
    state.source.width = state.original.width;
    state.source.height = state.original.height;
    state.source.fileName = state.original.fileName;
    state.source.downloadUrl = null;

    showLoadedImage({
        previewUrl: '',
        fileName: state.original.fileName,
        width: state.original.width,
        height: state.original.height,
        naturalWidth: state.original.width,
        naturalHeight: state.original.height,
        scaled: false,
    });
    refreshSourceInfo(state.source, state.source.fileName);
    hideLoading();
    void switchMode(state.currentMode);
}

function init() {
    syncStrokeInputs();
    attachGlobalDnD();
    attachClipboardPaste();
    attachUiEvents();
    resetWorkspaceUI();
}

init();