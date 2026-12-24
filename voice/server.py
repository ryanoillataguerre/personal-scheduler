"""Speech to text for Dayloop: Whisper, on this machine and nowhere else.

POST /transcribe  a recording in the body, in any format a browser makes
                  -> {"text": "..."}
GET  /healthcheck -> 200

It has no sign-in of its own. Only the backend can reach it, and recordings
are never written to disk or logged.
"""
import glob
import io
import json
import os
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import av
import numpy as np
import sherpa_onnx

RATE = 16_000
MAX_BYTES = 10 * 1024 * 1024
MAX_SECONDS = 120
# Whisper hears 30 seconds at a time. A little less leaves room at the edge.
WINDOW = 28 * RATE
# Quieter than this throughout is an empty room. Whisper makes words up for it.
SILENCE = 0.004

MODEL = os.environ.get("MODEL_DIR", "/model")


def one(pattern):
    return glob.glob(os.path.join(MODEL, pattern))[0]


recognizer = sherpa_onnx.OfflineRecognizer.from_whisper(
    encoder=one("*-encoder.int8.onnx"),
    decoder=one("*-decoder.int8.onnx"),
    tokens=one("*-tokens.txt"),
    language="en",
    task="transcribe",
    num_threads=int(os.environ.get("THREADS", "4")),
)
# One recording at a time, so a few people talking at once cannot take the
# whole processor or double the memory.
turn = threading.Lock()


def decode(data):
    """The recording as 16 kHz mono samples between -1 and 1."""
    out = []
    length = 0
    with av.open(io.BytesIO(data)) as container:
        resampler = av.AudioResampler(format="flt", layout="mono", rate=RATE)
        for frame in container.decode(audio=0):
            for piece in resampler.resample(frame):
                samples = piece.to_ndarray().reshape(-1)
                out.append(samples)
                length += len(samples)
            if length >= MAX_SECONDS * RATE:
                break
    return np.concatenate(out) if out else np.zeros(0, dtype=np.float32)


def split(samples):
    """Pieces Whisper can take, cut at the quietest moment near each limit."""
    while len(samples) > WINDOW:
        step = RATE // 10
        tail = samples[WINDOW - 8 * RATE : WINDOW]
        loud = [
            float(np.abs(tail[i : i + step]).mean()) for i in range(0, len(tail), step)
        ]
        cut = WINDOW - 8 * RATE + int(np.argmin(loud)) * step
        yield samples[:cut]
        samples = samples[cut:]
    yield samples


def transcribe(data):
    samples = decode(data)
    words = []
    for piece in split(samples):
        if len(piece) < RATE // 5 or np.sqrt(np.mean(piece**2)) < SILENCE:
            continue
        with turn:
            stream = recognizer.create_stream()
            stream.accept_waveform(RATE, piece)
            recognizer.decode_stream(stream)
        words.append(stream.result.text.strip())
    return " ".join(w for w in words if w)


class Handler(BaseHTTPRequestHandler):
    # A sender that stalls does not hold a thread for ever.
    timeout = 30

    def reply(self, status, body):
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        self.reply(200 if self.path == "/healthcheck" else 404, {})

    def do_POST(self):
        if self.path != "/transcribe":
            return self.reply(404, {})
        length = int(self.headers.get("Content-Length") or 0)
        if not 0 < length <= MAX_BYTES:
            return self.reply(413, {"error": "Too long, or empty."})
        data = self.rfile.read(length)
        try:
            text = transcribe(data)
        except (av.error.FFmpegError, IndexError, ValueError) as e:
            print(f"Could not read a recording: {type(e).__name__}", flush=True)
            return self.reply(422, {"error": "That is not a recording."})
        self.reply(200, {"text": text})

    def log_message(self, *_):
        pass


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8000"))
    print(f"voice listening on port {port}...", flush=True)
    ThreadingHTTPServer(("0.0.0.0", port), Handler).serve_forever()
