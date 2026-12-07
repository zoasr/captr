<#
.SYNOPSIS
  Build the Windows release artifacts: NSIS installer + portable zip + SHA256SUMS.
  See docs/PACKAGING_PLAN.md Phase 5.

.DESCRIPTION
  1. pnpm install --frozen-lockfile (skip with -SkipInstall)
  2. Fetch pinned OCR models into src-tauri/resources/models/ (scripts/fetch_ocr_models.py)
  3. Stage ONNX Runtime DLLs into src-tauri/resources/ (tauri.conf bundle.resources)
  4. pnpm tauri build --target x86_64-pc-windows-msvc (NSIS per tauri.conf bundle.targets)
  5. Collect artifacts into release-artifacts/: Captr_<ver>_x64-setup.exe,
     Captr_<ver>_portable-x64.zip, SHA256SUMS.txt

  Prerequisites on PATH: node+pnpm, cargo (MSVC), cmake, python (or uv as fallback).
  ONNX Runtime DLLs come from $env:CAPTR_ORT_DLL if set, else the ort-sys download
  cache under %LOCALAPPDATA%\ort.pyke.io (populated by any previous cargo build).
#>
param(
    [switch]$SkipInstall,
    # Authenticode certificate thumbprint (cert must be in the user/machine store).
    # Omit for unsigned builds (SmartScreen warning until reputation builds).
    [string]$SigningThumbprint = ''
)

$ErrorActionPreference = 'Stop'
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Set-Location $RepoRoot

function Invoke-Step([string]$Name, [scriptblock]$Body) {
    Write-Host "`n=== $Name ===" -ForegroundColor Cyan
    & $Body
    if ($LASTEXITCODE -ne 0) { throw "Step failed: $Name (exit $LASTEXITCODE)" }
}

function Resolve-Python {
    if ($env:CAPTR_PYTHON) { return $env:CAPTR_PYTHON }
    if (Get-Command python -ErrorAction SilentlyContinue) { return 'python' }
    if (Get-Command uv -ErrorAction SilentlyContinue) { return 'uv run python' }
    throw 'No python found (set CAPTR_PYTHON, or install python/uv).'
}

# CMake is required by ct2rs-sys at build time. VS Build Tools bundle a CMake
# that is not on PATH by default — discover it via vswhere before failing.
if (-not (Get-Command cmake -ErrorAction SilentlyContinue)) {
    $vswhere = 'C:\Program Files (x86)\Microsoft Visual Studio\Installer\vswhere.exe'
    $cmakeExe = $null
    if (Test-Path $vswhere) {
        $cmakeExe = & $vswhere -all -products '*' -find 'Common7\IDE\CommonExtensions\Microsoft\CMake\CMake\bin\cmake.exe' | Select-Object -First 1
    }
    if ($cmakeExe -and (Test-Path $cmakeExe)) {
        $env:PATH = "$(Split-Path $cmakeExe);$env:PATH"
        Write-Host "cmake not on PATH; using VS-bundled $cmakeExe"
    } else {
        throw 'cmake not found on PATH. Install CMake (VS C++ Build Tools bundle one) - see README prerequisites.'
    }
}

# ct2rs `mkl` feature downloads Intel MKL via NuGet at build time (intel-onemkl-prebuild
# shells out to nuget.exe). CI runners include it; dev machines may not — fetch standalone.
if (-not (Get-Command nuget -ErrorAction SilentlyContinue)) {
    $nugetBin = Join-Path $env:TEMP 'captr-bin'
    New-Item -ItemType Directory -Force $nugetBin | Out-Null
    $nugetExe = Join-Path $nugetBin 'nuget.exe'
    if (-not (Test-Path $nugetExe)) {
        Write-Host 'nuget not on PATH; downloading standalone nuget.exe'
        Invoke-WebRequest -Uri 'https://dist.nuget.org/win-x86-commandline/latest/nuget.exe' -OutFile $nugetExe
    }
    $env:PATH = "$nugetBin;$env:PATH"
}

# Low-RAM machines OOM in captr_lib release codegen (single huge rustc/LLVM process
# plus parallel jobs). Cap cargo parallelism when free RAM is tight; CI (16 GB) unaffected.
if (-not $env:CARGO_BUILD_JOBS) {
    $freeGb = [math]::Round((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1MB, 1)
    if ($freeGb -lt 6) {
        $env:CARGO_BUILD_JOBS = '2'
        Write-Host "free RAM ${freeGb} GB < 6 GB; CARGO_BUILD_JOBS=2 (override by setting the env var)"
    }
}

$Version = (Get-Content src-tauri\tauri.conf.json -Raw | ConvertFrom-Json).version
$Artifacts = Join-Path $RepoRoot 'release-artifacts'
New-Item -ItemType Directory -Force $Artifacts | Out-Null
Write-Host "Captr $Version release build"

if (-not $SkipInstall) {
    Invoke-Step 'pnpm install' { pnpm install --frozen-lockfile }
}

Invoke-Step 'Fetch OCR models' {
    $pythonCmd = Resolve-Python
    if ($pythonCmd -eq 'uv run python') { uv run python scripts\fetch_ocr_models.py }
    else { & $pythonCmd scripts\fetch_ocr_models.py }
}

Invoke-Step 'Stage ONNX Runtime DLLs' {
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
}

# Optional bundle overrides via a --config file (kept out of tauri.conf.json so
# unsigned/keyless builds stay the default): updater artifacts when a signing
# key env is present, Authenticode when a thumbprint is passed.
$buildConfig = $null
$override = @{}
if ($env:TAURI_SIGNING_PRIVATE_KEY) {
    $override['bundle'] = @{ createUpdaterArtifacts = $true }
} else {
    Write-Host 'TAURI_SIGNING_PRIVATE_KEY not set; skipping updater artifacts'
}
if ($SigningThumbprint) {
    if (-not $override.ContainsKey('bundle')) { $override['bundle'] = @{} }
    $override['bundle']['windows'] = @{
        certificateThumbprint = $SigningThumbprint
        digestAlgorithm = 'sha256'
        timestampUrl = 'http://timestamp.digicert.com'
    }
}
if ($override.Count -gt 0) {
    $buildConfig = Join-Path $env:TEMP 'captr-build-override.json'
    $override | ConvertTo-Json -Depth 5 | Set-Content $buildConfig -Encoding utf8
    Write-Host "build override config: $buildConfig"
}

# Longer than the step timeouts: tauri build includes the ct2rs C++ compile.
Invoke-Step 'tauri build (NSIS)' {
    if ($buildConfig) { pnpm tauri build --target x86_64-pc-windows-msvc --config $buildConfig }
    else { pnpm tauri build --target x86_64-pc-windows-msvc }
}

Invoke-Step 'Collect artifacts' {
    $releaseDir = 'src-tauri\target\x86_64-pc-windows-msvc\release'
    $setup = Get-ChildItem "$releaseDir\bundle\nsis\*.exe" | Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if (-not $setup) { throw "NSIS installer not found under $releaseDir\bundle\nsis" }
    $setupDest = Join-Path $Artifacts "Captr_${Version}_x64-setup.exe"
    Copy-Item $setup.FullName $setupDest -Force

    # Updater artifacts (only when TAURI_SIGNING_PRIVATE_KEY was set for the build).
    # Tauri drops latest.json in the bundle root and .sig files next to each
    # installer (bundle\nsis\); search recursively instead of assuming a spot.
    $latestJson = Get-ChildItem "$releaseDir\bundle" -Recurse -Filter 'latest.json' -ErrorAction SilentlyContinue |
        Select-Object -First 1 -ExpandProperty FullName
    $sigs = Get-ChildItem "$releaseDir\bundle" -Recurse -Filter '*.sig' -ErrorAction SilentlyContinue
    if ($latestJson) {
        Copy-Item $latestJson $Artifacts -Force
        Write-Host "copied updater latest.json from $latestJson"
    }
    foreach ($sig in $sigs) {
        Copy-Item $sig.FullName $Artifacts -Force
        Write-Host "copied updater signature $($sig.Name)"
    }
    # Tauri emits the .sig but (2.12.x) no latest.json for NSIS builds; generate
    # it in the standard updater format when a signature exists. The download
    # URL assumes the tag-release asset name Captr_<version>_x64-setup.exe and
    # uses the actual tag (GITHUB_REF_NAME in CI, e.g. v0.1.0-beta.1) when set.
    $setupSig = $sigs | Where-Object { $_.Name -like '*setup.exe.sig' } | Select-Object -First 1
    if ($setupSig -and -not $latestJson) {
        $slug = 'zoasr/captr'
        $remote = (git remote get-url origin 2>$null)
        if ($remote -match 'github\.com[:/]([^/]+/[^/.]+)') { $slug = $Matches[1] }
        $tagName = "v$Version"
        if ($env:GITHUB_REF_NAME -match '^v') { $tagName = $env:GITHUB_REF_NAME }
        $latestObj = [ordered]@{
            version = $Version
            notes = ''
            pub_date = (Get-Date -AsUTC -Format 'yyyy-MM-ddTHH:mm:ssZ')
            platforms = [ordered]@{
                'windows-x86_64' = [ordered]@{
                    signature = (Get-Content $setupSig.FullName -Raw).Trim()
                    url = "https://github.com/$slug/releases/download/$tagName/Captr_${Version}_x64-setup.exe"
                }
            }
        }
        $latestObj | ConvertTo-Json -Depth 5 | Set-Content (Join-Path $Artifacts 'latest.json') -Encoding utf8
        Write-Host "generated latest.json (signature from $($setupSig.Name), slug $slug)"
    }

    # Portable zip: same layout the installer produces (exe + DLLs at root,
    # models/ + licenses/ beside it so exe-relative lookups keep working).
    $stage = Join-Path $Artifacts "portable-$Version"
    if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
    New-Item -ItemType Directory -Force $stage | Out-Null
    Copy-Item "$releaseDir\captr.exe" $stage -Force
    Copy-Item 'src-tauri\resources\onnxruntime.dll' $stage -Force
    Copy-Item 'src-tauri\resources\onnxruntime_providers_shared.dll' $stage -Force
    Copy-Item 'src-tauri\resources\vcomp140.dll' $stage -Force
    Copy-Item 'src-tauri\resources\models' (Join-Path $stage 'models') -Recurse -Force
    Copy-Item 'src-tauri\resources\licenses' (Join-Path $stage 'licenses') -Recurse -Force
    $zipDest = Join-Path $Artifacts "Captr_${Version}_portable-x64.zip"
    if (Test-Path $zipDest) { Remove-Item $zipDest -Force }
    Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $zipDest -CompressionLevel Optimal
    Remove-Item $stage -Recurse -Force

    $hashTargets = @($setupDest, $zipDest)
    if (Test-Path (Join-Path $Artifacts 'latest.json')) {
        $hashTargets += (Join-Path $Artifacts 'latest.json')
    }
    $hashLines = $hashTargets | ForEach-Object {
        $h = Get-FileHash $_ -Algorithm SHA256
        "$($h.Hash.ToLower())  $(Split-Path $_ -Leaf)"
    }
    $hashLines | Set-Content (Join-Path $Artifacts 'SHA256SUMS.txt') -Encoding ascii
    $hashLines | ForEach-Object { Write-Host $_ }
}

Write-Host "`nDone. Artifacts in $Artifacts :" -ForegroundColor Green
Get-ChildItem $Artifacts | ForEach-Object {
    Write-Host ("  {0}  ({1:N1} MB)" -f $_.Name, ($_.Length / 1MB))
}
