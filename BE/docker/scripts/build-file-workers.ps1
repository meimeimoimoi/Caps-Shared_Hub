param([switch]$IncludeProbe, [switch]$ExportOnly, [switch]$PythonOnly)
$ErrorActionPreference = 'Stop'
if ($PythonOnly -and ($ExportOnly -or $IncludeProbe)) { throw 'Use -PythonOnly by itself.' }
$repo = (Resolve-Path (Join-Path $PSScriptRoot '../../..')).Path
$stage = Join-Path $repo ('.tmp/file-worker-build-' + [Guid]::NewGuid().ToString('N'))
$config = Join-Path $stage 'docker-config'
$pythonContext = Join-Path $stage 'python'
$exportContext = Join-Path $stage 'export'
New-Item -ItemType Directory -Force $config, "$pythonContext/app/core", "$pythonContext/src", $exportContext | Out-Null

if (-not $ExportOnly) {
    # Explicit allowlists: never send the repository, environment files or credentials as a build context.
    Copy-Item -LiteralPath "$repo/BE/docker/file-workers/Python.Dockerfile" -Destination "$pythonContext/Dockerfile"
    Copy-Item -LiteralPath "$repo/BE/docker/file-workers/python_worker.py", "$repo/BE/docker/file-workers/requirements.txt" -Destination $pythonContext
    Copy-Item -LiteralPath "$repo/BE/ai-service/app/core/document_extractor.py" -Destination "$pythonContext/app/core"
    foreach ($name in @('docx_reader', 'pdf_reader', 'ocr', 'legal_parser', 'references', 'vbhn', 'normalize', 'rsc')) {
        Copy-Item -LiteralPath "$repo/crawler/src/$name.py" -Destination "$pythonContext/src"
    }
    docker --config $config build --pull=false -t caps-file-python:fix03d $pythonContext
    if ($LASTEXITCODE -ne 0) { throw 'Python file worker image build failed.' }
    if ($PythonOnly) { return }
}

Push-Location "$repo/BE"
try {
    dotnet publish "$repo/BE/workflow/ExportWorker/ExportWorker.csproj" --no-restore --configuration Release -p:UseAppHost=false -o "$exportContext/publish"
    if ($LASTEXITCODE -ne 0) { throw 'Export worker publish failed. Restore existing packages first.' }
} finally {
    Pop-Location
}
Copy-Item -LiteralPath "$repo/BE/docker/file-workers/Export.Dockerfile" -Destination "$exportContext/Dockerfile"
docker --config $config build --pull=false -t caps-file-export:fix03e2 $exportContext
if ($LASTEXITCODE -ne 0) { throw 'Export file worker image build failed.' }

if ($IncludeProbe) {
    $probeContext = Join-Path $stage 'probe'
    New-Item -ItemType Directory -Force $probeContext | Out-Null
    Copy-Item -LiteralPath "$repo/BE/docker/file-workers/Probe.Dockerfile" -Destination "$probeContext/Dockerfile"
    Copy-Item -LiteralPath "$repo/BE/docker/file-workers/probe_worker.py" -Destination $probeContext
    docker --config $config build --pull=false -t caps-file-probe:fix03d $probeContext
    if ($LASTEXITCODE -ne 0) { throw 'Sandbox probe fixture image build failed.' }
}
