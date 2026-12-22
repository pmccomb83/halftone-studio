/* global AudioWorkletProcessor, registerProcessor, sampleRate */

/**
 * Captures mono input from the Web Audio graph and posts small Float32Array
 * chunks to the main thread. The output stays silent; the node only exists
 * to pull audio through the graph while recording.
 */
class HalftoneCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.active = false;
    this.bufferSize = 4096;
    this.buffer = new Float32Array(this.bufferSize);
    this.offset = 0;
    this.port.onmessage = (event) => {
      const type = event.data && event.data.type;
      if (type === 'start') {
        this.active = true;
      } else if (type === 'stop') {
        this.active = false;
        this.flush();
        this.port.postMessage({ type: 'done' });
      }
    };
  }

  flush() {
    if (this.offset === 0) return;
    const chunk = this.buffer.slice(0, this.offset);
    this.offset = 0;
    this.port.postMessage({ type: 'samples', data: chunk }, [chunk.buffer]);
  }

  process(inputs) {
    const input = inputs[0];
    const channel = input && input[0];

    if (this.active && channel && channel.length > 0) {
      let cursor = 0;
      while (cursor < channel.length) {
        const remaining = this.bufferSize - this.offset;
        const take = Math.min(remaining, channel.length - cursor);
        this.buffer.set(channel.subarray(cursor, cursor + take), this.offset);
        this.offset += take;
        cursor += take;
        if (this.offset === this.bufferSize) this.flush();
      }
    }

    // Keep the processor alive for the whole recording session.
    return true;
  }
}

registerProcessor('halftone-capture', HalftoneCaptureProcessor);
