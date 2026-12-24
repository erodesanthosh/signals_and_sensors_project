/**
 * Pure TypeScript RIFF/WAVE PCM encoder and parser.
 * Avoids browser AudioContext.decodeAudioData() resampling so high-rate
 * FM-modulated WAV files (e.g. 48 kHz / 96 kHz) preserve exact carrier spectra.
 */

export interface DecodedWavData {
  sampleRate: number;
  numChannels: number;
  bitsPerSample: number;
  audioFormat: number;
  /** Mono normalized samples in [-1, 1] */
  samples: Float32Array;
  durationSec: number;
}

/**
 * Encodes mono samples in [-1, 1] as a standard 16-bit signed PCM RIFF/WAVE file.
 */
export function encodeMonoWav16(
  samples: Float32Array | Float64Array,
  sampleRate: number
): Uint8Array {
  const numSamples = samples.length;
  const dataBytes = numSamples * 2;
  const totalBytes = 44 + dataBytes;
  const buffer = new ArrayBuffer(totalBytes);
  const view = new DataView(buffer);

  // RIFF chunk descriptor
  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(view, 8, "WAVE");

  // fmt sub-chunk (16 bytes PCM)
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // ByteRate = sampleRate * 1 * 2
  view.setUint16(32, 2, true); // BlockAlign
  view.setUint16(34, 16, true); // BitsPerSample

  // data sub-chunk
  writeAscii(view, 36, "data");
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    let s = samples[i];
    if (s > 1) s = 1;
    else if (s < -1) s = -1;
    const pcm = s < 0 ? Math.round(s * 32768) : Math.round(s * 32767);
    view.setInt16(offset, Math.max(-32768, Math.min(32767, pcm)), true);
    offset += 2;
  }

  return new Uint8Array(buffer);
}

/**
 * Parses a RIFF/WAVE ArrayBuffer directly without sample-rate conversion.
 * Supports 8-bit, 16-bit, 24-bit, 32-bit PCM and 32-bit IEEE float, mono or multi-channel.
 */
export function parseWavBuffer(buffer: ArrayBuffer): DecodedWavData {
  if (buffer.byteLength < 44) {
    throw new Error("Invalid WAV file: buffer too short.");
  }

  const view = new DataView(buffer);
  if (readAscii(view, 0, 4) !== "RIFF" || readAscii(view, 8, 4) !== "WAVE") {
    throw new Error("Invalid WAV file: missing RIFF/WAVE header.");
  }

  let audioFormat = 0;
  let numChannels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let dataOffset = -1;
  let dataSize = 0;

  let offset = 12;
  while (offset + 8 <= buffer.byteLength) {
    const chunkId = readAscii(view, offset, 4);
    const chunkSize = view.getUint32(offset + 4, true);
    const payloadOffset = offset + 8;

    if (chunkId === "fmt ") {
      if (chunkSize < 16 || payloadOffset + 16 > buffer.byteLength) {
        throw new Error("Invalid WAV file: truncated fmt chunk.");
      }
      audioFormat = view.getUint16(payloadOffset, true);
      numChannels = view.getUint16(payloadOffset + 2, true);
      sampleRate = view.getUint32(payloadOffset + 4, true);
      bitsPerSample = view.getUint16(payloadOffset + 14, true);
    } else if (chunkId === "data") {
      dataOffset = payloadOffset;
      dataSize = Math.min(chunkSize, buffer.byteLength - payloadOffset);
      break;
    }

    // WAV chunks are word-aligned (padded to even byte count)
    offset = payloadOffset + chunkSize + (chunkSize % 2);
  }

  if (sampleRate <= 0 || numChannels <= 0 || dataOffset < 0) {
    throw new Error("Invalid WAV file: missing fmt or data chunk.");
  }

  const bytesPerSample = bitsPerSample / 8;
  const frameStride = bytesPerSample * numChannels;
  if (frameStride <= 0) {
    throw new Error(`Unsupported WAV bitsPerSample: ${bitsPerSample}.`);
  }

  const numFrames = Math.floor(dataSize / frameStride);
  const samples = new Float32Array(numFrames);

  for (let i = 0; i < numFrames; i++) {
    let sum = 0;
    const frameStart = dataOffset + i * frameStride;

    for (let ch = 0; ch < numChannels; ch++) {
      const pos = frameStart + ch * bytesPerSample;
      let val = 0;

      if (audioFormat === 1) {
        // Uncompressed PCM
        if (bitsPerSample === 8) {
          val = (view.getUint8(pos) - 128) / 128;
        } else if (bitsPerSample === 16) {
          val = view.getInt16(pos, true) / 32768;
        } else if (bitsPerSample === 24) {
          const b0 = view.getUint8(pos);
          const b1 = view.getUint8(pos + 1);
          const b2 = view.getUint8(pos + 2);
          let signed = b0 | (b1 << 8) | (b2 << 16);
          if (signed & 0x800000) signed |= ~0xffffff;
          val = signed / 8388608;
        } else if (bitsPerSample === 32) {
          val = view.getInt32(pos, true) / 2147483648;
        } else {
          throw new Error(`Unsupported PCM bit depth: ${bitsPerSample}-bit.`);
        }
      } else if (audioFormat === 3 && bitsPerSample === 32) {
        // IEEE 754 float32
        val = view.getFloat32(pos, true);
      } else {
        throw new Error(
          `Unsupported WAV format code ${audioFormat} (${bitsPerSample}-bit).`
        );
      }

      sum += val;
    }

    samples[i] = sum / numChannels;
  }

  return {
    sampleRate,
    numChannels,
    bitsPerSample,
    audioFormat,
    samples,
    durationSec: numFrames / sampleRate,
  };
}

function writeAscii(view: DataView, offset: number, text: string) {
  for (let i = 0; i < text.length; i++) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

function readAscii(view: DataView, offset: number, length: number): string {
  let out = "";
  for (let i = 0; i < length; i++) {
    out += String.fromCharCode(view.getUint8(offset + i));
  }
  return out;
}
