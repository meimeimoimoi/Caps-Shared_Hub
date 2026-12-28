FROM python:3.12-slim-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends libarchive-tools tesseract-ocr tesseract-ocr-vie \
    && rm -rf /var/lib/apt/lists/*
COPY requirements.txt /opt/requirements.txt
RUN pip install --no-cache-dir -r /opt/requirements.txt
COPY app /opt/app
COPY src /opt/src
COPY python_worker.py /opt/python_worker.py
ENV PYTHONPATH=/opt PYTHONDONTWRITEBYTECODE=1 OMP_THREAD_LIMIT=1
USER 65532:65532
WORKDIR /work
ENTRYPOINT ["/usr/bin/timeout", "--signal=KILL", "60s", "python", "-I", "/opt/python_worker.py"]
