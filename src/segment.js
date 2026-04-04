import { SAM_MODEL_ID } from './config.js';
import { MAX_DIMENSION } from './config.js';
import { dom } from './dom.js';
import { state } from './state.js';
import {
    canvasToBlob,
    cropPixelsToContent,
    disposeTensorLike,
    getCanvasPoint,
    resizePixelsToLimit,
    revokeObjectUrl,
    setCanvasPixels,
} from './utils.js';
import {
    configureOverlay,
    drawSegmentOverlay,
    renderSourceImage,
    setResultMeta,
    setSegmentStatus,
    showSegmentWorkspace,
} from './ui.js';

function resetSegmentPromptState() {
    state.segment.points = [];
    state.segment.labels = [];
    state.segment.mask = null;
    state.segment.applied = false;
    dom.applySegmentBtn.disabled = true;
}

export function resetSegmentForNewImage() {
    clearTimeout(state.segment.decodeTimer);
    state.segment.decodeTimer = null;
    state.segment.imageGeneration += 1;
    state.segment.imageEncoded = false;
    state.segment.decodeGeneration += 1;
    resetSegmentPromptState();
    disposeTensorLike(state.segment.embeddings);
    disposeTensorLike(state.segment.inputs);
    state.segment.embeddings = null;
    state.segment.inputs = null;
}

async function loadTransformers() {
    if (!state.segment.transformersLib) {
        state.segment.transformersLib = await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3');
    }

    return state.segment.transformersLib;
}

export async function ensureSegmentModelLoaded() {
    if (state.segment.modelLoaded || state.segment.modelLoading) {
        return;
    }

    state.segment.modelLoading = true;
    setSegmentStatus('loading', '모델 다운로드 중...', 0);

    try {
        const { SamModel, AutoProcessor } = await loadTransformers();
        const progressByFile = {};

        const progressCallback = (progress) => {
            if (progress.status !== 'progress') {
                return;
            }

            progressByFile[progress.file] = progress.progress;
            const values = Object.values(progressByFile);
            const avgProgress = values.reduce((sum, value) => sum + value, 0) / values.length;
            setSegmentStatus('loading', `모델 다운로드 중... ${avgProgress.toFixed(0)}%`, avgProgress);
        };

        const [model, processor] = await Promise.all([
            SamModel.from_pretrained(SAM_MODEL_ID, {
                dtype: 'fp32',
                progress_callback: progressCallback,
            }),
            AutoProcessor.from_pretrained(SAM_MODEL_ID),
        ]);

        state.segment.model = model;
        state.segment.processor = processor;
        state.segment.modelLoaded = true;
        setSegmentStatus('loading', '모델 로드 완료');
    } catch (error) {
        console.error('SAM loading error:', error);
        setSegmentStatus('error', `모델 로드 실패: ${error.message}`);
    } finally {
        state.segment.modelLoading = false;
    }
}

export async function prepareSegmentImage() {
    if (!state.segment.modelLoaded || !state.source.pixels) {
        return;
    }

    const generation = state.segment.imageGeneration;
    setSegmentStatus('encoding', '이미지 분석 중...');
    dom.segmentInteractive.classList.add('hidden');

    try {
        const { RawImage } = await loadTransformers();
        const tempCanvas = document.createElement('canvas');
        setCanvasPixels(
            tempCanvas,
            new Uint8ClampedArray(state.source.pixels),
            state.source.width,
            state.source.height,
        );

        const blob = await canvasToBlob(tempCanvas);
        const blobUrl = URL.createObjectURL(blob);
        const rawImage = await RawImage.read(blobUrl);
        URL.revokeObjectURL(blobUrl);

        if (generation !== state.segment.imageGeneration) {
            return;
        }

        disposeTensorLike(state.segment.embeddings);
        disposeTensorLike(state.segment.inputs);
        state.segment.inputs = await state.segment.processor(rawImage);
        state.segment.embeddings = await state.segment.model.get_image_embeddings(state.segment.inputs);

        if (generation !== state.segment.imageGeneration) {
            return;
        }

        state.segment.imageEncoded = true;
        showSegmentWorkspace(state.source, Boolean(state.segment.mask));
        setSegmentStatus('ready', '이미지를 클릭하여 객체를 선택하세요');
    } catch (error) {
        console.error('Segment image encoding error:', error);
        setSegmentStatus('error', `이미지 분석 실패: ${error.message}`);
    }
}

export async function activateSegmentMode() {
    await ensureSegmentModelLoaded();

    if (!state.segment.modelLoaded || !state.source.pixels) {
        return;
    }

    if (!state.segment.imageEncoded) {
        await prepareSegmentImage();
        return;
    }

    showSegmentWorkspace(state.source, Boolean(state.segment.mask));
    setSegmentStatus('ready', '이미지를 클릭하여 객체를 선택하세요');

    if (state.segment.mask) {
        drawSegmentOverlay({
            mask: state.segment.mask,
            points: state.segment.points,
            labels: state.segment.labels,
            width: state.source.width,
            height: state.source.height,
        });
    }
}

function scheduleDecode() {
    clearTimeout(state.segment.decodeTimer);
    state.segment.decodeTimer = setTimeout(() => {
        decodeMask().catch((error) => {
            console.error('Mask decode error:', error);
        });
    }, 30);
}

export function handleSegmentCanvasClick(event) {
    if (state.currentMode !== 'segment' || !state.segment.imageEncoded) {
        return;
    }

    if (state.segment.applied) {
        state.segment.applied = false;
        renderSourceImage(state.source);
        dom.overlayCanvas.classList.remove('hidden');
        dom.downloadBtn.disabled = true;
    }

    if (!event.shiftKey && !event.ctrlKey && !event.metaKey) {
        state.segment.points = [];
        state.segment.labels = [];
    }

    const point = getCanvasPoint(event, dom.overlayCanvas);
    const label = event.ctrlKey || event.metaKey ? 0 : 1;

    state.segment.points.push(point);
    state.segment.labels.push(label);

    drawSegmentOverlay({
        mask: state.segment.mask,
        points: state.segment.points,
        labels: state.segment.labels,
        width: state.source.width,
        height: state.source.height,
    });

    scheduleDecode();
}

async function decodeMask() {
    if (!state.segment.embeddings || state.segment.points.length === 0) {
        return;
    }

    const generation = ++state.segment.decodeGeneration;
    const startedAt = performance.now();
    const { Tensor } = await loadTransformers();

    const originalSizes = state.segment.inputs.original_sizes[0];
    const reshapedSizes = state.segment.inputs.reshaped_input_sizes[0];
    const scaleX = reshapedSizes[1] / originalSizes[1];
    const scaleY = reshapedSizes[0] / originalSizes[0];

    const flatPoints = state.segment.points.flatMap((point) => [point.x * scaleX, point.y * scaleY]);
    const pointTensor = new Tensor('float32', Float32Array.from(flatPoints), [1, 1, state.segment.points.length, 2]);
    const labelTensor = new Tensor(
        'int64',
        BigInt64Array.from(state.segment.labels.map((label) => BigInt(label))),
        [1, 1, state.segment.labels.length],
    );

    let outputs;
    let masks;

    try {
        outputs = await state.segment.model({
            ...state.segment.embeddings,
            input_points: pointTensor,
            input_labels: labelTensor,
        });

        if (generation !== state.segment.decodeGeneration) {
            return;
        }

        const scores = outputs.iou_scores.data;
        let bestIndex = 0;
        for (let index = 1; index < scores.length; index += 1) {
            if (scores[index] > scores[bestIndex]) {
                bestIndex = index;
            }
        }

        masks = await state.segment.processor.post_process_masks(
            outputs.pred_masks,
            state.segment.inputs.original_sizes,
            state.segment.inputs.reshaped_input_sizes,
        );

        if (generation !== state.segment.decodeGeneration) {
            return;
        }

        const maskTensor = masks[0];
        const maskHeight = maskTensor.dims[maskTensor.dims.length - 2];
        const maskWidth = maskTensor.dims[maskTensor.dims.length - 1];
        const maskSize = maskHeight * maskWidth;
        const nextMask = new Uint8Array(maskSize);
        const offset = bestIndex * maskSize;

        for (let index = 0; index < maskSize; index += 1) {
            nextMask[index] = maskTensor.data[offset + index] ? 1 : 0;
        }

        state.segment.mask = nextMask;
        dom.applySegmentBtn.disabled = false;
        setResultMeta(`마스크 생성: ${(performance.now() - startedAt).toFixed(0)}ms`, `${state.source.width} × ${state.source.height}px`);
        drawSegmentOverlay({
            mask: state.segment.mask,
            points: state.segment.points,
            labels: state.segment.labels,
            width: state.source.width,
            height: state.source.height,
        });
    } finally {
        disposeTensorLike(pointTensor);
        disposeTensorLike(labelTensor);
        disposeTensorLike(outputs?.pred_masks);
        disposeTensorLike(outputs?.iou_scores);
        disposeTensorLike(masks);
    }
}

export async function applySegment() {
    if (!state.segment.mask || !state.source.pixels) {
        return;
    }

    const startedAt = performance.now();
    const result = new Uint8ClampedArray(state.source.width * state.source.height * 4);

    for (let index = 0; index < state.segment.mask.length; index += 1) {
        if (!state.segment.mask[index]) {
            continue;
        }

        const offset = index * 4;
        result[offset] = state.source.pixels[offset];
        result[offset + 1] = state.source.pixels[offset + 1];
        result[offset + 2] = state.source.pixels[offset + 2];
        result[offset + 3] = state.source.pixels[offset + 3];
    }

    const cropped = cropPixelsToContent(result, state.source.width, state.source.height);
    const normalized = resizePixelsToLimit(cropped.pixels, cropped.width, cropped.height, MAX_DIMENSION);
    const normalizedPixels = new Uint8ClampedArray(normalized.pixels);

    dom.overlayCanvas.classList.add('hidden');
    setCanvasPixels(dom.resultCanvas, normalizedPixels, normalized.width, normalized.height);
    setResultMeta(`처리 시간: ${(performance.now() - startedAt).toFixed(0)}ms`, `${normalized.width} × ${normalized.height}px`);

    // Chain mode operations: the latest applied result becomes next source input.
    state.source.pixels = normalizedPixels.slice();
    state.source.width = normalized.width;
    state.source.height = normalized.height;

    revokeObjectUrl(state.source.downloadUrl);
    state.source.downloadUrl = URL.createObjectURL(await canvasToBlob(dom.resultCanvas));
    state.segment.applied = true;
    dom.downloadBtn.disabled = false;

    // Invalidate previous SAM prompt/embedding state for the new base image.
    resetSegmentForNewImage();
}

export function resetSegmentPrompts() {
    resetSegmentPromptState();
    revokeObjectUrl(state.source.downloadUrl);
    state.source.downloadUrl = null;
    renderSourceImage(state.source);
    configureOverlay(state.source.width, state.source.height, true);
    drawSegmentOverlay({
        mask: null,
        points: state.segment.points,
        labels: state.segment.labels,
        width: state.source.width,
        height: state.source.height,
    });
    dom.downloadBtn.disabled = true;
}

export function getSegmentDownloadSuffix() {
    return 'segment';
}

export function disposeSegmentState() {
    resetSegmentForNewImage();
    revokeObjectUrl(state.source.downloadUrl);
    state.source.downloadUrl = null;
}