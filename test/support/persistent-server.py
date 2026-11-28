"""Start the real CueReport runtime and an isolated loopback test workspace."""
from pathlib import Path
import secrets
import signal
import sys
import threading

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'tools'))

from http_server import make_server
from persistence import Persistence


def main(data_directory):
    with make_server('127.0.0.1', 0, ROOT / 'docs', 'cuereport') as server:
        origin = f'http://127.0.0.1:{server.server_port}'
        server.persistence = Persistence('cuereport', ROOT / 'docs', {
            'APP_DATA_DIR': data_directory,
            'APP_PUBLIC_ORIGIN': origin,
            'APP_LOCAL_HTTP': '1',
            'APP_SESSION_SECRET': secrets.token_hex(32),
        })

        def stop(*_):
            threading.Thread(target=server.shutdown, daemon=True).start()

        signal.signal(signal.SIGTERM, stop)
        signal.signal(signal.SIGINT, stop)
        print(origin, flush=True)
        server.serve_forever(poll_interval=0.1)


if __name__ == '__main__':
    main(sys.argv[1])
