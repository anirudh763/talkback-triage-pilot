'use strict';
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');

async function checkNativeAudio(page) {
  await page.evaluate(() => {
    const NativeAudioContext = window.AudioContext;
    window.cueProbe = { created: 0, resumed: 0, starts: 0, connections: 0, ended: 0, meters: [] };

    // Delegate to the actual Web Audio methods. The extra node measures the app's
    // gain output and emits silence, leaving the original speaker path intact.
    window.AudioContext = class extends NativeAudioContext {
      constructor(...args) {
        super(...args);
        cueProbe.context = this;
        cueProbe.created++;
      }

      resume() {
        cueProbe.resumed++;
        return super.resume();
      }

      createOscillator() {
        const oscillator = super.createOscillator();
        const start = oscillator.start.bind(oscillator);
        const connect = oscillator.connect.bind(oscillator);
        oscillator.start = (...args) => {
          cueProbe.starts++;
          return start(...args);
        };
        oscillator.connect = (...args) => {
          cueProbe.connections++;
          return connect(...args);
        };
        oscillator.addEventListener('ended', () => { cueProbe.ended++; });
        return oscillator;
      }

      createGain() {
        const gain = super.createGain();
        const connect = gain.connect.bind(gain);
        const meter = new AudioWorkletNode(this, 'cue-meter');
        const reading = { meter };
        meter.port.onmessage = ({ data }) => {
          if (data.signal !== undefined) reading.signal = data.signal;
          if (data.sample !== undefined) reading.sample = data.sample;
        };
        cueProbe.meters.push(reading);
        connect(meter);
        meter.connect(this.destination);
        gain.connect = (...args) => {
          cueProbe.connections++;
          return connect(...args);
        };
        return gain;
      }
    };
  });
  assert.equal(await page.evaluate(() => cueProbe.created), 0);
  await page.getByRole('button', { name: 'Enable sound cues', exact: true }).click();
  await page.getByRole('button', { name: 'Mute sound cues', exact: true }).waitFor();
  assert.equal(await page.evaluate(() => cueProbe.created), 1);
  assert.equal(await page.evaluate(() => cueProbe.context.state), 'running');
  const worklet = readFileSync(path.join(__dirname, 'cue-meter.js'), 'utf8');
  await page.evaluate(async source => {
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    try {
      await cueProbe.context.audioWorklet.addModule(url);
    } finally {
      URL.revokeObjectURL(url);
    }
  }, worklet);

  await page.getByRole('navigation', { name: 'Main', exact: true })
    .getByRole('link', { name: 'Workbench', exact: true }).click();
  await page.locator('#sample-scenario>summary').press('Enter');
  await page.locator('#run-demo').click();
  await page.locator('#demo-status').filter({ hasText: 'Offline check complete' }).waitFor();
  assert.deepEqual(await page.evaluate(() => [cueProbe.starts, cueProbe.meters.length, cueProbe.connections]), [1, 1, 2]);
  assert.equal(await page.evaluate(() => CueAudio.cue('demo')), false);
  assert.equal(await page.evaluate(() => CueAudio.cue('typing')), false);
  await page.waitForFunction(() => cueProbe.meters[0]?.signal > 0.00001);
  console.log('Actual demo PCM RMS > 0:', await page.evaluate(() => cueProbe.meters[0].signal));

  await page.getByRole('navigation', { name: 'Report tools', exact: true })
    .getByRole('link', { name: 'Ablation', exact: true }).click();
  await page.locator('#ablation-run').click();
  await page.waitForFunction(() => cueProbe.meters[1]?.signal > 0.00001);
  assert.equal(await page.evaluate(() => cueProbe.starts), 2);
  await page.waitForFunction(() => cueProbe.ended === 2);

  await page.keyboard.press('Alt+Shift+m');
  assert.equal(await page.evaluate(() => CueAudio.cue('repair')), false);
  await assertSilence(page);

  await page.keyboard.press('Alt+Shift+m');
  await page.evaluate(() => cueProbe.context.suspend());
  const resumes = await page.evaluate(() => cueProbe.resumed);
  assert.equal(await page.evaluate(() => CueAudio.cue('repair')), false);
  assert.equal(await page.evaluate(() => cueProbe.resumed), resumes);
  await page.keyboard.press('Alt+Shift+m');
  await page.keyboard.press('Alt+Shift+m');
  await page.waitForFunction(() => cueProbe.context.state === 'running');
  assert(await page.evaluate(() => cueProbe.resumed) > resumes);

  await page.evaluate(() => {
    const input = document.querySelector('#audio-volume');
    input.value = '0';
    input.dispatchEvent(new Event('input'));
  });
  assert.equal(await page.evaluate(() => CueAudio.cue('repair')), false);
  await assertSilence(page);
  assert.equal(await page.evaluate(() => cueProbe.starts), 2);
}

async function assertSilence(page) {
  await page.evaluate(() => {
    const reading = cueProbe.meters.at(-1);
    delete reading.sample;
    reading.meter.port.postMessage('sample');
  });
  await page.waitForFunction(() => cueProbe.meters.at(-1).sample !== undefined);
  assert.equal(await page.evaluate(() => cueProbe.meters.at(-1).sample), 0);
}

module.exports = { checkNativeAudio };
