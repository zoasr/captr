<#
.SYNOPSIS
  Stage the gitignored bundle resources Tauri validates at compile time:
  OCR models + ONNX Runtime DLLs + VCOMP140.DLL into src-tauri/resources/.

.DESCRIPTION
  src-tauri/tauri.conf.json lists these under bundle.resources, and Tauri's
  build script fails (`resource path ... doesn't exist`) on a fresh clone
  until they exist — even for `pnpm tauri dev` / `cargo build`, not just
  `tauri build`. Run once after cloning (and after fetch_ocr_models.py
  changes); outputs are gitignored. scripts/build-release.ps1 calls this.

  1. Fetch pinned OCR models into src-tauri/resources/models/ (scripts/fetch_ocr_models.py)
  2. Stage ONNX Runtime DLLs from $env:CAPTR_ORT_DLL or the ort-sys download
     cache under %LOCALAPPDATA%\ort.pyke.io (else download the prebuilt tarball)
  3. Stage VCOMP140.DLL from System32 or the VS install directories

  -SkipModels skips the model download (65 MB, needs network) and only
  creates the empty models/ directory, which is enough to compile; OCR then
  downloads models on first run (see ocr/models.rs cache fallback).
#>
param(
    [switch]$SkipModels
)

$ErrorActionPreference = 'Stop'
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Set-Location $RepoRoot

function Resolve-Python {
    if ($env:CAPTR_PYTHON) { return $env:CAPTR_PYTHON }
    if (Get-Command python -ErrorAction SilentlyContinue) { return 'python' }
    throw 'No python found (set CAPTR_PYTHON, or install python).'
}

if ($SkipModels) {
    New-Item -ItemType Directory -Force 'src-tauri\resources\models' | Out-Null
    Write-Host 'skipping model fetch (-SkipModels); created src-tauri\resources\models\'
} else {
    & (Resolve-Python) scripts\fetch_ocr_models.py
    if ($LASTEXITCODE -ne 0) { throw "fetch_ocr_models.py failed (exit $LASTEXITCODE)" }
}

$dlls = @('onnxruntime.dll', 'onnxruntime_providers_shared.dll')
$srcDir = $null
if ($env:CAPTR_ORT_DLL -and (Test-Path $env:CAPTR_ORT_DLL)) {
    $srcDir = $env:CAPTR_ORT_DLL
} else {
    $cache = Join-Path $env:LOCALAPPDATA 'ort.pyke.io\dfbin\x86_64-pc-windows-msvc'
    $found = Get-ChildItem $cache -Recurse -Filter onnxruntime.dll -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($found) { $srcDir = $found.Directory.FullName }
}
if (-not $srcDir) {
    # Cold cache (e.g. CI): download the exact ort-sys prebuilt tarball.
    # URL+hash mirror ort-sys 2.0.0-rc.9 dist.txt (cu12 feature set, ONNX Runtime 1.20.0).
    $tgzUrl = 'https://parcel.pyke.io/v2/delivery/ortrs/packages/msort-binary/1.20.0/ortrs_dylib_cu12-v1.20.0-x86_64-pc-windows-msvc.tgz'
    $tgzHash = '066B955521FD8C7CDFFD29630F3612FD13AF25FD0DB013AE4C66E1D8E67E5618'
    $work = Join-Path $env:TEMP 'captr-ort-download'
    New-Item -ItemType Directory -Force $work | Out-Null
    $tgz = Join-Path $work 'ort.tgz'
    Write-Host "downloading ONNX Runtime prebuilt: $tgzUrl"
    Invoke-WebRequest -Uri $tgzUrl -OutFile $tgz
    $actual = (Get-FileHash $tgz -Algorithm SHA256).Hash
    if ($actual -ne $tgzHash) { throw "ONNX Runtime tarball hash mismatch: got $actual" }
    tar -xzf $tgz -C $work
    if ($LASTEXITCODE -ne 0) { throw 'tar extraction of ONNX Runtime tarball failed' }
    $found = Get-ChildItem $work -Recurse -Filter onnxruntime.dll | Select-Object -First 1
    if (-not $found) { throw 'onnxruntime.dll not found in downloaded tarball' }
    $srcDir = $found.Directory.FullName
}
foreach ($dll in $dlls) {
    Copy-Item (Join-Path $srcDir $dll) 'src-tauri\resources' -Force
    Write-Host "staged $dll from $srcDir"
}

# OpenMP runtime for oneDNN/MKL (ct2rs dnnl+mkl backends link VCOMP140.DLL dynamically).
$vcompDest = 'src-tauri\resources\vcomp140.dll'
$vcomp = Join-Path $env:SystemRoot 'System32\vcomp140.dll'
if (-not (Test-Path $vcomp)) {
    $vcomp = Get-ChildItem 'C:\Program Files\Microsoft Visual Studio','C:\Program Files (x86)\Microsoft Visual Studio','D:\Microsoft Visual Studio' -Recurse -Filter vcomp140.dll -ErrorAction SilentlyContinue |
        Where-Object { $_.FullName -match 'x64' } | Select-Object -First 1 -ExpandProperty FullName
}
if (-not $vcomp -or -not (Test-Path $vcomp)) {
    throw 'VCOMP140.DLL not found (needed by the dnnl/mkl translation backends). Install the VC++ Redistributable or VS Build Tools.'
}
Copy-Item $vcomp $vcompDest -Force
Write-Host "staged vcomp140.dll from $vcomp"
Write-Host 'done. src-tauri\resources\ now contains models/, onnxruntime*.dll, vcomp140.dll'
