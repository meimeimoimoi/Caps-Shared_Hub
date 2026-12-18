FROM caps-file-python:fix03d
COPY probe_worker.py /opt/probe_worker.py
ENTRYPOINT ["/usr/bin/timeout", "--signal=KILL", "3s", "python", "-I", "/opt/probe_worker.py"]
