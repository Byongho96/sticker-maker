import { dom } from './dom.js';
import { MAX_DIMENSION } from './config.js';
import { state } from './state.js';
import { resetSegmentForNewImage } from './segment.js';
import { cropPixelsToContent, hexToRgb, resizePixelsToLimit, revokeObjectUrl, setCanvasPixels, canvasToBlob } from './utils.js';
import { hideLoading, setResultMeta, showLoading } from './ui.js';

function createStrokeWorker() {
    const code = `'use strict';
function edt1d(f,d,v,z,n){
    let k=0;v[0]=0;z[0]=-1e20;z[1]=1e20;
    for(let q=1;q<n;q++){
        const fq=f[q],qq=q*q;
        let s=(fq+qq-f[v[k]]-v[k]*v[k])/(2*(q-v[k]));
        while(s<=z[k]){k--;s=(fq+qq-f[v[k]]-v[k]*v[k])/(2*(q-v[k]));}
        k++;v[k]=q;z[k]=s;z[k+1]=1e20;
    }
    k=0;
    for(let q=0;q<n;q++){
        while(z[k+1]<q)k++;
        const dq=q-v[k];d[q]=dq*dq+f[v[k]];
    }
}
function edt2d(grid,w,h){
    const m=Math.max(w,h);
    const f=new Float32Array(m),d=new Float32Array(m);
    const v=new Int32Array(m),z=new Float32Array(m+1);
    for(let y=0;y<h;y++){
        const o=y*w;
        for(let x=0;x<w;x++)f[x]=grid[o+x];
        edt1d(f,d,v,z,w);
        for(let x=0;x<w;x++)grid[o+x]=d[x];
    }
    for(let x=0;x<w;x++){
        for(let y=0;y<h;y++)f[y]=grid[y*w+x];
        edt1d(f,d,v,z,h);
        for(let y=0;y<h;y++)grid[y*w+x]=d[y];
    }
}
self.onmessage=function(event){
    const { rgba, width, height, strokeWidth, strokeR, strokeG, strokeB } = event.data;
    const src=new Uint8ClampedArray(rgba);
    const alphaThreshold=16;
    const extraPad=Math.max(8,Math.ceil(strokeWidth*.5));
    const pad=strokeWidth+extraPad;
    const pw=width+2*pad, ph=height+2*pad;
    const total=pw*ph;
    const INF=(pw+ph)*(pw+ph);
    const grid=new Float32Array(total);
    grid.fill(INF);
    for(let y=0;y<height;y++){
        const sr=y*width, dr=(y+pad)*pw+pad;
        for(let x=0;x<width;x++){
            if(src[(sr+x)*4+3]>=alphaThreshold)grid[dr+x]=0;
        }
    }
    edt2d(grid,pw,ph);
    const out=new Uint8ClampedArray(total*4);
    const sw2=strokeWidth*strokeWidth;
    for(let y=0;y<ph;y++){
        for(let x=0;x<pw;x++){
            const i=y*pw+x, off=i*4;
            const ox=x-pad, oy=y-pad;
            let r=0,g=0,b=0,a=0;
            if(ox>=0&&ox<width&&oy>=0&&oy<height){
                const so=(oy*width+ox)*4;
                r=src[so];g=src[so+1];b=src[so+2];a=src[so+3];
            }
            if(grid[i]<=sw2){
                const t=a/255;
                out[off]=(r*t+strokeR*(1-t)+.5)|0;
                out[off+1]=(g*t+strokeG*(1-t)+.5)|0;
                out[off+2]=(b*t+strokeB*(1-t)+.5)|0;
                out[off+3]=255;
            }else{
                out[off]=r;out[off+1]=g;out[off+2]=b;out[off+3]=a;
            }
        }
    }
    self.postMessage({ rgba: out.buffer, width: pw, height: ph }, [out.buffer]);
};`;

    const blob = new Blob([code], { type: 'text/javascript' });
    const workerUrl = URL.createObjectURL(blob);
    const worker = new Worker(workerUrl);
    URL.revokeObjectURL(workerUrl);
    return worker;
}

export function setStrokeBaseFromSource() {
    if (!state.source.pixels) {
        return;
    }

    state.strokeBase.pixels = state.source.pixels.slice();
    state.strokeBase.width = state.source.width;
    state.strokeBase.height = state.source.height;
}

export function resetStrokeBase() {
    state.strokeBase.pixels = null;
    state.strokeBase.width = 0;
    state.strokeBase.height = 0;
}

export async function applyStroke() {
    const basePixels = state.strokeBase.pixels || state.source.pixels;
    const baseWidth = state.strokeBase.width || state.source.width;
    const baseHeight = state.strokeBase.height || state.source.height;

    if (!basePixels) {
        return;
    }

    const strokeWidth = Number(dom.strokeNum.value);
    const extraPadding = Math.max(8, Math.ceil(strokeWidth * 0.5));
    const [strokeR, strokeG, strokeB] = hexToRgb(dom.strokeColor.value);
    const startedAt = performance.now();

    showLoading('테두리 처리 중...');
    dom.applyBtn.disabled = true;
    dom.downloadBtn.disabled = true;

    if (state.strokeWorker) {
        state.strokeWorker.terminate();
    }

    state.strokeWorker = createStrokeWorker();

    state.strokeWorker.onmessage = async (event) => {
        const { rgba, width, height } = event.data;
        const rawPixels = new Uint8ClampedArray(rgba);
        const cropped = cropPixelsToContent(rawPixels, width, height, extraPadding, 16);
        const normalized = resizePixelsToLimit(cropped.pixels, cropped.width, cropped.height, MAX_DIMENSION);
        const pixels = new Uint8ClampedArray(normalized.pixels);
        const elapsed = performance.now() - startedAt;

        dom.overlayCanvas.classList.add('hidden');
        setCanvasPixels(dom.resultCanvas, pixels, normalized.width, normalized.height);
        setResultMeta(`처리 시간: ${elapsed.toFixed(0)}ms`, `${normalized.width} × ${normalized.height}px`);

        // Chain mode operations: the latest applied result becomes next source input.
        state.source.pixels = pixels.slice();
        state.source.width = normalized.width;
        state.source.height = normalized.height;
        resetSegmentForNewImage();

        revokeObjectUrl(state.source.downloadUrl);
        state.source.downloadUrl = URL.createObjectURL(await canvasToBlob(dom.resultCanvas));
        dom.downloadBtn.disabled = false;
        dom.applyBtn.disabled = false;
        hideLoading();

        state.strokeWorker.terminate();
        state.strokeWorker = null;
    };

    state.strokeWorker.onerror = (error) => {
        console.error('Stroke worker error:', error);
        dom.applyBtn.disabled = false;
        hideLoading();
        alert('테두리 처리 중 오류가 발생했습니다.');
    };

    const buffer = basePixels.buffer.slice(0);
    state.strokeWorker.postMessage({
        rgba: buffer,
        width: baseWidth,
        height: baseHeight,
        strokeWidth,
        strokeR,
        strokeG,
        strokeB,
    }, [buffer]);
}

export function cleanupStrokeWorker() {
    if (state.strokeWorker) {
        state.strokeWorker.terminate();
        state.strokeWorker = null;
    }
}