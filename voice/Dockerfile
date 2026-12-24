# Whisper, for speaking a task instead of typing it. The model is part of the
# image, so nothing is downloaded when it runs and nothing said leaves here.
FROM python:3.13-slim AS model
# "base.en" needs about 650 MB of memory. "small.en" hears names and mumbling
# better, needs about 1.1 GB and takes about twice as long.
ARG WHISPER_MODEL=base.en
ADD https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-whisper-${WHISPER_MODEL}.tar.bz2 /tmp/model.tar.bz2
RUN set -eu; \
    case "$WHISPER_MODEL" in \
      base.en) sum=475bc7052ce299c007f6d5d5407ba8601f819a2867f6eecee510ed17df581542 ;; \
      small.en) sum=0cdba2b8aaab69e04847f3427cc9709574112e67913a1a84b7fec3a8729faa9a ;; \
      *) echo "WHISPER_MODEL must be base.en or small.en" >&2; exit 1 ;; \
    esac; \
    echo "$sum  /tmp/model.tar.bz2" | sha256sum -c -; \
    mkdir /model; \
    python -c "import tarfile; t = tarfile.open('/tmp/model.tar.bz2'); [t.extract(m, '/tmp/x', filter='data') for m in t if m.name.endswith(('int8.onnx', 'tokens.txt'))]"; \
    mv /tmp/x/*/* /model/

FROM python:3.13-slim
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY --from=model /model /model
COPY server.py ./
USER nobody
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --start-interval=2s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/healthcheck', timeout=4)"
CMD ["python", "server.py"]
