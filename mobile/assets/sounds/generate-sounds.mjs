// Regenerates the scan feedback sounds (self-generated, CC0; see LICENSE.md).
// Run from mobile/: `node assets/sounds/generate-sounds.mjs`. Output: 16-bit PCM mono 44.1 kHz WAV.
import { Buffer } from 'node:buffer';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SAMPLE_RATE_HZ = 44100;
const PEAK_AMPLITUDE = 0.5;
const FADE_SECONDS = 0.008;
const OUTPUT_DIRECTORY = dirname(fileURLToPath(import.meta.url));

// A tone glides linearly from startFrequencyHz to endFrequencyHz, with a short fade in and out so
// the waveform starts and ends at zero (no clicks).
function renderTone({ startFrequencyHz, endFrequencyHz, durationSeconds }) {
  const sampleCount = Math.round(durationSeconds * SAMPLE_RATE_HZ);
  const fadeSampleCount = Math.round(FADE_SECONDS * SAMPLE_RATE_HZ);
  const samples = new Float64Array(sampleCount);
  let phase = 0;
  for (let index = 0; index < sampleCount; index += 1) {
    const progress = index / sampleCount;
    const frequencyHz = startFrequencyHz + (endFrequencyHz - startFrequencyHz) * progress;
    phase += (2 * Math.PI * frequencyHz) / SAMPLE_RATE_HZ;
    const fadeIn = Math.min(1, index / fadeSampleCount);
    const fadeOut = Math.min(1, (sampleCount - 1 - index) / fadeSampleCount);
    // Gentle exponential decay keeps it chirp-like rather than a flat beep.
    const decay = Math.exp(-3 * progress);
    // A quiet second harmonic softens the pure sine.
    const waveform = Math.sin(phase) + 0.2 * Math.sin(2 * phase);
    samples[index] = (waveform / 1.2) * PEAK_AMPLITUDE * fadeIn * fadeOut * decay;
  }
  return samples;
}

function renderSilence(durationSeconds) {
  return new Float64Array(Math.round(durationSeconds * SAMPLE_RATE_HZ));
}

function concatenate(parts) {
  const totalLength = parts.reduce((sum, part) => sum + part.length, 0);
  const combined = new Float64Array(totalLength);
  let offset = 0;
  for (const part of parts) {
    combined.set(part, offset);
    offset += part.length;
  }
  return combined;
}

function encodeWav(samples) {
  const bytesPerSample = 2;
  const dataByteLength = samples.length * bytesPerSample;
  const buffer = Buffer.alloc(44 + dataByteLength);
  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataByteLength, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16); // fmt chunk size
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(1, 22); // mono
  buffer.writeUInt32LE(SAMPLE_RATE_HZ, 24);
  buffer.writeUInt32LE(SAMPLE_RATE_HZ * bytesPerSample, 28); // byte rate
  buffer.writeUInt16LE(bytesPerSample, 32); // block align
  buffer.writeUInt16LE(16, 34); // bits per sample
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataByteLength, 40);
  samples.forEach((sample, index) => {
    const clamped = Math.max(-1, Math.min(1, sample));
    buffer.writeInt16LE(Math.round(clamped * 32767), 44 + index * bytesPerSample);
  });
  return buffer;
}

// Success: a short rising chirp (two quick ascending notes).
const scanSuccessSamples = concatenate([
  renderTone({ startFrequencyHz: 1046, endFrequencyHz: 1175, durationSeconds: 0.07 }),
  renderSilence(0.015),
  renderTone({ startFrequencyHz: 1568, endFrequencyHz: 1760, durationSeconds: 0.11 }),
]);

// Warning: a lower, flat double tone.
const scanWarningSamples = concatenate([
  renderTone({ startFrequencyHz: 440, endFrequencyHz: 440, durationSeconds: 0.12 }),
  renderSilence(0.05),
  renderTone({ startFrequencyHz: 392, endFrequencyHz: 392, durationSeconds: 0.14 }),
]);

writeFileSync(join(OUTPUT_DIRECTORY, 'scan-success.wav'), encodeWav(scanSuccessSamples));
writeFileSync(join(OUTPUT_DIRECTORY, 'scan-warning.wav'), encodeWav(scanWarningSamples));
