<#
.SYNOPSIS
  Bump the Captr version for a release: syncs the base version across
  tauri.conf.json / Cargo.toml / package.json / README badge, refreshes
  Cargo.lock, inserts a CHANGELOG.md section skeleton, and optionally
  commits + tags. The git tag (`v<full version>`) is the release identity;
  repo files carry the base version only and the full version (with any
  `-alpha.N` suffix) is injected at build time by build-release.ps1.

.EXAMPLE
  ./scripts/bump-version.ps1 -Channel alpha -DryRun
  # Next alpha in the current train (current base, next N).

.EXAMPLE
  ./scripts/bump-version.ps1 -Channel alpha -Bump minor
  # New train: 0.1.0 -> 0.2.0-alpha.1, files bumped, CHANGELOG skeleton added.

.EXAMPLE
  ./scripts/bump-version.ps1 -Channel stable
  # Promote the current train: 0.2.0 -> tag v0.2.0.

.EXAMPLE
  ./scripts/bump-version.ps1 -Version v0.2.0-rc.1 -Tag
  # Explicit version (validated against existing tags), then commit the
  # bump files and create annotated tag v0.2.0-rc.1. Requires a clean tree.

.NOTES
  Channel order is alpha < beta < rc < stable (SemVer precedence, the same
  order the updater compares). Moving a channel backwards within a train
  (e.g. alpha after beta) is refused; start a new train with -Bump instead.
  Never reuse a version: the computed/explicit full version must be strictly
  greater than every existing tag and must not already exist or have a
  CHANGELOG section.
#>
[CmdletBinding()]
param(
    # Release channel to bump to. Omit when -Version is given.
    [ValidateSet('alpha', 'beta', 'rc', 'stable')]
    [string]$Channel,

    # Start a new train at the bumped base version (suffix resets to .1).
    # Without it, the next increment within the current train is computed.
    [ValidateSet('major', 'minor', 'patch')]
    [string]$Bump,

    # Explicit full version, with or without the leading 'v'.
    [string]$Version,

    # Print the plan, write nothing.
    [switch]$DryRun,

    # Commit the bumped files and create the annotated git tag.
    # Requires a clean tracked working tree before the run.
    [switch]$Tag,

    # Skip `cargo update -p captr` (Cargo.lock keeps the old version).
    [switch]$SkipLock
)

$ErrorActionPreference = 'Stop'
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Set-Location $RepoRoot

$ChannelOrder = @{ alpha = 0; beta = 1; rc = 2; stable = 3 }

function Parse-Version([string]$Text) {
    # Returns a pscustomobject @{ Base; Parts; Channel; N; Full } or $null.
    if ($Text -notmatch '^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(alpha|beta|rc)\.([1-9]\d*))?$') { return $null }
    $channel = if ($Matches[4]) { $Matches[4] } else { 'stable' }
    $base = "$($Matches[1]).$($Matches[2]).$($Matches[3])"
    [pscustomobject]@{
        Base    = $base
        Parts   = @([int]$Matches[1], [int]$Matches[2], [int]$Matches[3])
        Channel = $channel
        N       = if ($Matches[5]) { [int]$Matches[5] } else { 0 }
        Full    = if ($channel -eq 'stable') { $base } else { "$base-$channel.$($Matches[5])" }
    }
}

function Compare-Version($A, $B) {
    # SemVer precedence: base parts, then channel order, then N. Returns -1/0/1.
    for ($i = 0; $i -lt 3; $i++) {
        if ($A.Parts[$i] -ne $B.Parts[$i]) { return [Math]::Sign($A.Parts[$i] - $B.Parts[$i]) }
    }
    $d = $ChannelOrder[$A.Channel] - $ChannelOrder[$B.Channel]
    if ($d -ne 0) { return [Math]::Sign($d) }
    return [Math]::Sign($A.N - $B.N)
}

function Format-Version($Parts, [string]$Chan, [int]$Num) {
    $base = "$($Parts[0]).$($Parts[1]).$($Parts[2])"
    if ($Chan -eq 'stable') { return $base }
    return "$base-$Chan.$Num"
}

function Read-FileVersion([string]$Path, [string]$Pattern) {
    $text = Get-Content $Path -Raw
    if ($text -notmatch $Pattern) { throw "Could not find version in $Path" }
    return $Matches[1]
}

# --- Current state -----------------------------------------------------------

$confVersion = Read-FileVersion 'src-tauri\tauri.conf.json' '"version"\s*:\s*"([^"]+)"'
$current = Parse-Version $confVersion
if (-not $current) { throw "tauri.conf.json version '$confVersion' is not MAJOR.MINOR.PATCH[-channel.N]" }

$cargoVersion = Read-FileVersion 'src-tauri\Cargo.toml' '(?m)^version\s*=\s*"([^"]+)"'
$packageVersion = Read-FileVersion 'package.json' '"version"\s*:\s*"([^"]+)"'
foreach ($pair in @(@('Cargo.toml', $cargoVersion), @('package.json', $packageVersion))) {
    $parsed = Parse-Version $pair[1]
    if (-not $parsed -or $parsed.Base -ne $current.Base) {
        throw "$($pair[0]) version '$($pair[1])' disagrees with tauri.conf.json base '$($current.Base)'; sync them first."
    }
}

$tags = @(git tag --list 'v*' | ForEach-Object { Parse-Version $_ } | Where-Object { $_ })
$tagNames = @(git tag --list 'v*')

# --- Resolve the target version ----------------------------------------------

if ($Version) {
    if ($Channel -or $Bump) { throw '-Version cannot be combined with -Channel/-Bump.' }
    $target = Parse-Version $Version
    if (-not $target) { throw "'$Version' is not MAJOR.MINOR.PATCH[-alpha.N|-beta.N|-rc.N]." }
} else {
    if (-not $Channel) { throw 'Give -Channel (alpha|beta|rc|stable) or an explicit -Version.' }
    if ($Bump) {
        $parts = @($current.Parts)
        switch ($Bump) {
            'major' { $parts = @(($parts[0] + 1), 0, 0) }
            'minor' { $parts = @($parts[0], ($parts[1] + 1), 0) }
            'patch' { $parts = @($parts[0], $parts[1], ($parts[2] + 1)) }
        }
        $target = Parse-Version (Format-Version $parts $Channel 1)
    } else {
        $train = @($tags | Where-Object { $_.Base -eq $current.Base })
        if ($train.Count -eq 0) {
            $target = Parse-Version (Format-Version $current.Parts $Channel 1)
        } else {
            $maxChannel = $train | Sort-Object { $ChannelOrder[$_.Channel] } | Select-Object -Last 1 -ExpandProperty Channel
            if ($ChannelOrder[$Channel] -lt $ChannelOrder[$maxChannel]) {
                throw "Channel '$Channel' goes backwards: this train already reached '$maxChannel'. Use -Bump minor for a new train."
            }
            if ($Channel -eq $maxChannel -and $Channel -ne 'stable') {
                $nextN = (($train | Where-Object Channel -eq $Channel | Measure-Object N -Maximum).Maximum) + 1
            } else {
                $nextN = 1
            }
            $target = Parse-Version (Format-Version $current.Parts $Channel $nextN)
        }
    }
}

$full = $target.Full
$tagName = "v$full"

if ($tagName -in $tagNames) { throw "Tag $tagName already exists." }
if ($tags.Count -gt 0) {
    $maxTag = $tags[0]
    foreach ($t in $tags) { if ((Compare-Version $t $maxTag) -gt 0) { $maxTag = $t } }
    if ((Compare-Version $target $maxTag) -le 0) {
        throw "$tagName is not greater than existing tag v$($maxTag.Full) (SemVer precedence)."
    }
}
$changelog = Get-Content 'CHANGELOG.md' -Raw
if ($changelog -match "(?m)^## \[$([regex]::Escape($full))\]") { throw "CHANGELOG.md already has a section for $full." }

# --- Plan --------------------------------------------------------------------

$baseChanged = $target.Base -ne $current.Base
Write-Host "Current base : $($current.Base)  (tauri.conf / Cargo.toml / package.json agree)"
Write-Host "Target       : $full  (channel: $($target.Channel), base: $($target.Base))" -ForegroundColor Cyan
Write-Host "Tag          : $tagName"
if ($DryRun) { Write-Host "Dry run: nothing written." -ForegroundColor Yellow; return }

if ($Tag) {
    $dirty = @(git status --porcelain | Where-Object { $_ -notmatch '^\?\?' })
    if ($dirty.Count -gt 0) { throw "-Tag needs a clean tracked tree first:`n$($dirty -join "`n")" }
}

# --- Write files -------------------------------------------------------------

$touched = @()
function Replace-InFile([string]$Path, [string]$Pattern, [string]$Replacement) {
    $text = Get-Content $Path -Raw
    $new = $text -replace $Pattern, $Replacement
    if ($new -eq $text) { throw "Nothing replaced in $Path (pattern stale?)" }
    [IO.File]::WriteAllText((Join-Path $RepoRoot $Path), $new, [Text.UTF8Encoding]::new($false))
}

if ($baseChanged) {
    Replace-InFile 'src-tauri\tauri.conf.json' '"version"\s*:\s*"[^"]+"' ('"version": "' + $target.Base + '"')
    Replace-InFile 'src-tauri\Cargo.toml' '(?m)^(version\s*=\s*)"[^"]+"' ('$1"' + $target.Base + '"')
    Replace-InFile 'package.json' '"version"\s*:\s*"[^"]+"' ('"version": "' + $target.Base + '"')
    if ((Get-Content 'README.md' -Raw) -match 'badge/version-([0-9.]+)-') {
        Replace-InFile 'README.md' 'badge/version-[0-9.]+-' ("badge/version-" + $target.Base + "-")
    }
    $touched += 'src-tauri\tauri.conf.json', 'src-tauri\Cargo.toml', 'package.json', 'README.md'
    Write-Host "Base bumped to $($target.Base) in tauri.conf.json, Cargo.toml, package.json, README badge."
} else {
    Write-Host "Base unchanged ($($target.Base)); suffix-only bump, repo files untouched."
}

if ($baseChanged -and -not $SkipLock) {
    & cargo update -p captr --manifest-path 'src-tauri\Cargo.toml'
    if ($LASTEXITCODE -ne 0) { throw "cargo update failed; re-run manually: cargo update -p captr" }
    $touched += 'src-tauri\Cargo.lock'
}

$banner = switch ($target.Channel) {
    'alpha'   { '> **Alpha release.** Expect rough edges - report issues on GitHub.' }
    'beta'    { '> **Beta release.** Feature-complete, still stabilizing - report issues on GitHub.' }
    'rc'      { '> **Release candidate.** Same build as the upcoming stable unless blockers appear.' }
    'stable'  { '> **Stable release.**' }
}
$today = Get-Date -Format 'yyyy-MM-dd'
$section = "## [$full] - $today`n`n$banner`n`n### Added`n`n- TODO`n`n### Changed`n`n- TODO`n`n### Fixed`n`n- TODO`n`n"
$idx = $changelog.IndexOf("`n## [")
if ($idx -lt 0) { throw 'CHANGELOG.md has no existing ## [version] section to insert before.' }
$newChangelog = $changelog.Substring(0, $idx + 1) + $section + $changelog.Substring($idx + 1)
[IO.File]::WriteAllText((Join-Path $RepoRoot 'CHANGELOG.md'), $newChangelog, [Text.UTF8Encoding]::new($false))
$touched += 'CHANGELOG.md'

Write-Host "CHANGELOG.md: inserted skeleton for $full (fill in the TODO bullets before releasing)." -ForegroundColor Cyan

if ($Tag) {
    @('src-tauri\tauri.conf.json', 'src-tauri\Cargo.toml', 'src-tauri\Cargo.lock', 'package.json', 'README.md', 'CHANGELOG.md') |
        Where-Object { $_ -in $touched } | ForEach-Object { git add -- $_ }
    git commit -m "chore(release): v$full" | Out-Null
    git tag -a $tagName -m "Captr v$full"
    if ($LASTEXITCODE -ne 0) { throw "git tag $tagName failed (commit was created; tag manually)." }
    Write-Host "Committed and tagged $tagName. Push with: git push && git push origin $tagName" -ForegroundColor Green
} else {
    Write-Host "Next: fill in CHANGELOG.md [$full], review the diff, commit, then: git tag -a $tagName -m 'Captr v$full'" -ForegroundColor Green
}
