<#
.SYNOPSIS
    Points the repository's docs folder at the team's Google Drive folder.
.DESCRIPTION
    docs/ is git-ignored; the only copy lives on Google Drive. This creates a directory junction
    (no administrator rights needed), so editing docs/ in the repo edits the Drive files directly.
    Google Drive for desktop must be running and the folder must be shared with you.
.PARAMETER DrivePath
    The Drive project folder on this machine, e.g. "G:\My Drive\Capstone Project - FA26 - FPT".
    For a folder shared with you, add a shortcut to My Drive first, then pass that path.
.EXAMPLE
    .\scripts\link-docs.ps1 -DrivePath "G:\My Drive\Capstone Project - FA26 - FPT"
#>
param(
    [Parameter(Mandatory = $true)]
    [string]$DrivePath
)
$ErrorActionPreference = "Stop"
$docs = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot "..\..\docs"))

if (-not (Test-Path (Join-Path $DrivePath "01-business"))) {
    throw "No 01-business folder under '$DrivePath'. Check that Google Drive is running and the path is the project folder."
}

if (Test-Path $docs) {
    $item = Get-Item $docs -Force
    if ($item.LinkType) {
        Write-Host "docs already links to $($item.Target). Nothing changed." -ForegroundColor Yellow
        return
    }
    # A real folder may hold local-only files; never overwrite it.
    throw "'$docs' is a real folder. Move or remove it yourself, then run this script again."
}

cmd /c mklink /J "$docs" "$DrivePath" | Out-Null
if ($LASTEXITCODE -ne 0) { throw "mklink failed with exit code $LASTEXITCODE." }
Write-Host "docs -> $DrivePath" -ForegroundColor Green
