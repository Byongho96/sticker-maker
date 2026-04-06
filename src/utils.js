export function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
}

export function hexToRgb(hex) {
    const value = parseInt(hex.slice(1), 16);
    return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

export function revokeObjectUrl(url) {
    if (url) {
        URL.revokeObjectURL(url);
    }
}

export function setCanvasPixels(canvas, pixels, width, height) {
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d').putImageData(new ImageData(pixels, width, height), 0, 0);
}

export function canvasToBlob(canvas, type = 'image/png') {
    return new Promise((resolve, reject) => {
        canvas.toBlob((blob) => {
            if (blob) {
                resolve(blob);
                return;
            }

            reject(new Error('Canvas blob 생성에 실패했습니다.'));
        }, type);
    });
}

export function getBaseName(fileName) {
    return fileName.replace(/\.[^.]+$/, '');
}

export function loadFileAsImage(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();

        reader.onload = () => {
            const image = new Image();
            image.onload = () => resolve(image);
            image.onerror = () => reject(new Error('이미지를 읽을 수 없습니다.'));
            image.src = reader.result;
        };

        reader.onerror = () => reject(new Error('파일을 읽을 수 없습니다.'));
        reader.readAsDataURL(file);
    });
}

export function resizeImageToLimit(image, maxDimension) {
    let width = image.naturalWidth;
    let height = image.naturalHeight;
    let scaled = false;

    if (width > maxDimension || height > maxDimension) {
        const ratio = Math.min(maxDimension / width, maxDimension / height);
        width = Math.round(width * ratio);
        height = Math.round(height * ratio);
        scaled = true;
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0, width, height);

    return {
        canvas,
        pixels: context.getImageData(0, 0, width, height).data.slice(),
        width,
        height,
        scaled,
    };
}

export function getCanvasPoint(event, canvas) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;

    return {
        x: Math.round((event.clientX - rect.left) * scaleX),
        y: Math.round((event.clientY - rect.top) * scaleY),
    };
}

export function setHidden(element, hidden) {
    element.classList.toggle('hidden', hidden);
}

export function disposeTensorLike(value) {
    if (!value) {
        return;
    }

    if (typeof value.dispose === 'function') {
        value.dispose();
        return;
    }

    if (Array.isArray(value)) {
        value.forEach(disposeTensorLike);
        return;
    }

    if (typeof value === 'object') {
        Object.values(value).forEach(disposeTensorLike);
    }
}

export function cropPixelsToContent(pixels, width, height, padding = 0, alphaThreshold = 1) {
    const safePadding = Math.max(0, Math.floor(padding));
    const safeAlphaThreshold = Math.max(0, Math.min(255, Math.floor(alphaThreshold)));
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;

    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            const alpha = pixels[(y * width + x) * 4 + 3];
            if (alpha < safeAlphaThreshold) {
                continue;
            }

            if (x < minX) minX = x;
            if (y < minY) minY = y;
            if (x > maxX) maxX = x;
            if (y > maxY) maxY = y;
        }
    }

    if (maxX === -1 || maxY === -1) {
        return {
            pixels: pixels.slice(),
            width,
            height,
            cropped: false,
        };
    }

    minX = Math.max(0, minX - safePadding);
    minY = Math.max(0, minY - safePadding);
    maxX = Math.min(width - 1, maxX + safePadding);
    maxY = Math.min(height - 1, maxY + safePadding);

    const croppedWidth = maxX - minX + 1;
    const croppedHeight = maxY - minY + 1;

    if (croppedWidth === width && croppedHeight === height) {
        return {
            pixels: pixels.slice(),
            width,
            height,
            cropped: false,
        };
    }

    const croppedPixels = new Uint8ClampedArray(croppedWidth * croppedHeight * 4);

    for (let y = 0; y < croppedHeight; y += 1) {
        for (let x = 0; x < croppedWidth; x += 1) {
            const srcIndex = ((minY + y) * width + (minX + x)) * 4;
            const dstIndex = (y * croppedWidth + x) * 4;
            croppedPixels[dstIndex] = pixels[srcIndex];
            croppedPixels[dstIndex + 1] = pixels[srcIndex + 1];
            croppedPixels[dstIndex + 2] = pixels[srcIndex + 2];
            croppedPixels[dstIndex + 3] = pixels[srcIndex + 3];
        }
    }

    return {
        pixels: croppedPixels,
        width: croppedWidth,
        height: croppedHeight,
        cropped: true,
    };
}

export function resizePixelsToLimit(pixels, width, height, maxDimension) {
    let nextWidth = width;
    let nextHeight = height;
    let scaled = false;

    if (nextWidth > maxDimension || nextHeight > maxDimension) {
        const ratio = Math.min(maxDimension / nextWidth, maxDimension / nextHeight);
        nextWidth = Math.round(nextWidth * ratio);
        nextHeight = Math.round(nextHeight * ratio);
        scaled = true;
    }

    const srcCanvas = document.createElement('canvas');
    srcCanvas.width = width;
    srcCanvas.height = height;
    srcCanvas.getContext('2d').putImageData(new ImageData(pixels, width, height), 0, 0);

    if (!scaled) {
        return {
            pixels: pixels.slice(),
            width,
            height,
            scaled: false,
        };
    }

    const dstCanvas = document.createElement('canvas');
    dstCanvas.width = nextWidth;
    dstCanvas.height = nextHeight;
    const dstContext = dstCanvas.getContext('2d');
    dstContext.drawImage(srcCanvas, 0, 0, nextWidth, nextHeight);

    return {
        pixels: dstContext.getImageData(0, 0, nextWidth, nextHeight).data.slice(),
        width: nextWidth,
        height: nextHeight,
        scaled: true,
    };
}