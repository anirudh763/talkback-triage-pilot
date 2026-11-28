// The worklet observes every native render block, even when browser timers stall.
class CueMeter extends AudioWorkletProcessor {
  constructor() {
    super();
    this.reportedSignal = false;
    this.sampleRequested = false;
    this.port.onmessage = () => { this.sampleRequested = true; };
  }

  process(inputs) {
    const samples = inputs[0]?.[0];
    let rms = 0;
    if (samples?.length) {
      let squares = 0;
      for (const sample of samples) squares += sample * sample;
      rms = Math.sqrt(squares / samples.length);
    }
    if (!this.reportedSignal && rms > 0.00001) {
      this.reportedSignal = true;
      this.port.postMessage({ signal: rms });
    }
    if (this.sampleRequested) {
      this.sampleRequested = false;
      this.port.postMessage({ sample: rms });
    }
    return true;
  }
}

registerProcessor('cue-meter', CueMeter);
