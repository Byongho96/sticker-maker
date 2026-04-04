import { DEFAULT_MODE } from './config.js';

export const state = {
    currentMode: DEFAULT_MODE,
    original: {
        pixels: null,
        width: 0,
        height: 0,
        fileName: '',
    },
    source: {
        pixels: null,
        width: 0,
        height: 0,
        fileName: '',
        downloadUrl: null,
    },
    strokeWorker: null,
    strokeBase: {
        pixels: null,
        width: 0,
        height: 0,
    },
    segment: {
        transformersLib: null,
        model: null,
        processor: null,
        embeddings: null,
        inputs: null,
        modelLoaded: false,
        modelLoading: false,
        imageEncoded: false,
        imageGeneration: 0,
        points: [],
        labels: [],
        mask: null,
        applied: false,
        decodeTimer: null,
        decodeGeneration: 0,
    },
};