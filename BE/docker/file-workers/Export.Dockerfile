FROM mcr.microsoft.com/dotnet/aspnet:9.0
RUN apt-get update && apt-get install -y --no-install-recommends libreoffice-writer fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/*
COPY publish /opt/worker
USER 65532:65532
WORKDIR /work
ENTRYPOINT ["/usr/bin/timeout", "--signal=KILL", "60s", "dotnet", "/opt/worker/Caps.Workflow.ExportWorker.dll"]
