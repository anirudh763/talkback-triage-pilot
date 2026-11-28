'use strict';
const { spawn } = require('node:child_process');
const { mkdtemp, realpath, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { createInterface } = require('node:readline');

async function startPersistentServer() {
  const override = process.env.CUEREPORT_BASE_URL;
  if (override) return { url: override.replace(/\/$/, ''), async close() {} };

  const dataDirectory = await mkdtemp(path.join(tmpdir(), 'cuereport-test-'));
  // macOS uses a symlinked temporary directory. Give the runtime its resolved path.
  const resolvedDataDirectory = await realpath(dataDirectory);
  const env = { ...process.env };
  delete env.APP_DATA_DIR;
  const python = process.env.PYTHON || 'python3';
  const child = spawn(python, [path.join(__dirname, 'persistent-server.py'), resolvedDataDirectory], {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  let startError;
  child.on('error', error => { startError = error; });
  child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-6000); });
  const exited = new Promise(resolve => child.once('close', resolve));
  const lines = createInterface({ input: child.stdout });

  const stopChild = () => child.kill('SIGTERM');
  const onInterrupt = () => close().finally(() => process.exit(130));
  const onTerminate = () => close().finally(() => process.exit(143));
  process.once('exit', stopChild);
  process.once('SIGINT', onInterrupt);
  process.once('SIGTERM', onTerminate);

  let closing;
  function close() {
    closing ??= (async () => {
      stopChild();
      const timer = setTimeout(() => child.kill('SIGKILL'), 2000);
      timer.unref();
      try {
        await exited;
      } finally {
        clearTimeout(timer);
        lines.close();
        process.off('exit', stopChild);
        process.off('SIGINT', onInterrupt);
        process.off('SIGTERM', onTerminate);
        await rm(dataDirectory, { recursive: true, force: true });
      }
    })();
    return closing;
  }

  let timeout;
  try {
    const url = await Promise.race([
      new Promise(resolve => lines.once('line', resolve)),
      exited.then(code => { throw startError || Error('Server exited with code ' + code); }),
      new Promise((_, reject) => { timeout = setTimeout(() => reject(Error('Server did not announce its URL')), 10000); }),
    ]);
    if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(url)) throw Error('Unexpected test server URL');
    const response = await fetch(url + '/readyz', { signal: AbortSignal.timeout(10000) });
    if (response.status !== 200) throw Error('Readiness returned HTTP ' + response.status);
    await response.arrayBuffer();
    return { url, close };
  } catch (error) {
    await close();
    throw Error('Could not start CueReport with ' + python + '. Install requirements-web.txt in an active Python environment.\n' +
      error.message + (stderr ? '\n' + stderr.trim() : ''), { cause: error });
  } finally {
    clearTimeout(timeout);
  }
}


module.exports = { startPersistentServer };
