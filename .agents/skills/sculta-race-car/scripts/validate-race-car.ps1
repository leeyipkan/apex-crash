<#
.SYNOPSIS
  Validate and export a Sculta race-car source file.

.DESCRIPTION
  Runs strict Sculta evaluation with critique and scene export, renders the
  standard race-car view set, verifies the exported GLB with `sculta inspect`,
  and prints a pass/fail summary with the measured bounding box.

.PARAMETER Source
  Path to the .sculta source file (required).

.PARAMETER Name
  Output slug. Defaults to the source file base name minus extension.

.PARAMETER OutDir
  Directory for the GLB. Default: assets/models.

.PARAMETER RenderDir
  Directory for PNG renders and the SVG blueprint. Default: assets/renders.

.PARAMETER Sculta
  Path to sculta.exe / sculta. Defaults to $env:SCULTA_BIN, then
  %LOCALAPPDATA%\sculta\bin\sculta.exe (Windows), then PATH.

.PARAMETER SkipBlueprint
  Skip the SVG blueprint export (large files for 100k+ face scenes).

.PARAMETER SkipViews
  Skip individual view renders after the quad render.

.EXAMPLE
  ./scripts/validate-race-car.ps1 -Source assets/models/bmw_m2_racing.sculta -Name bmw-m2-racing
#>
param(
  [Parameter(Mandatory = $true)][string]$Source,
  [string]$Name = '',
  [string]$OutDir = 'assets/models',
  [string]$RenderDir = 'assets/renders',
  [string]$Sculta = '',
  [switch]$SkipBlueprint,
  [switch]$SkipViews
)

$ErrorActionPreference = 'Stop'

function Resolve-Sculta {
  param([string]$Explicit)
  $candidates = @()
  if ($Explicit) { $candidates += $Explicit }
  if ($env:SCULTA_BIN) { $candidates += $env:SCULTA_BIN }
  if ($env:LOCALAPPDATA) { $candidates += (Join-Path $env:LOCALAPPDATA 'sculta\bin\sculta.exe') }
  $cmd = Get-Command sculta -ErrorAction SilentlyContinue
  if ($cmd) { $candidates += $cmd.Source }
  foreach ($candidate in $candidates) {
    if ($candidate -and (Test-Path -LiteralPath $candidate)) { return (Resolve-Path -LiteralPath $candidate).Path }
  }
  if ($Explicit) { throw "Sculta executable not found: $Explicit" }
  throw 'Sculta executable not found. Install it or pass -Sculta <path>, or set SCULTA_BIN.'
}

function Invoke-Step {
  param([string]$Label, [string[]]$Arguments)
  Write-Host "== $Label" -ForegroundColor Cyan
  $output = & $script:ScultaPath @Arguments 2>&1
  $code = $LASTEXITCODE
  $lines = @($output | ForEach-Object { [string]$_ })
  if ($code -ne 0) {
    $lines | Select-Object -Last 12 | ForEach-Object { Write-Host $_ }
    throw "$Label failed (exit $code)"
  }
  return $lines
}

if (-not (Test-Path -LiteralPath $Source)) { throw "Source not found: $Source" }
$sourcePath = (Resolve-Path -LiteralPath $Source).Path
$script:ScultaPath = Resolve-Sculta -Explicit $Sculta

if (-not $Name) { $Name = [System.IO.Path]::GetFileNameWithoutExtension($sourcePath) }
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
New-Item -ItemType Directory -Force -Path $RenderDir | Out-Null

$glb = Join-Path $OutDir "$Name.glb"
$quad = Join-Path $RenderDir "$Name-quad.png"
$blueprint = Join-Path $RenderDir "$Name-blueprint.svg"

$sourceText = Get-Content -LiteralPath $sourcePath -Raw
if ($sourceText -notmatch 'units\("mm"\)') {
  Write-Warning 'Source does not declare units("mm"); bbox/legend scaling may not match race-car convention.'
}

$evalArgs = @('eval', '--strict', '--critique', '--scene', '--out', $glb, '--render', $quad, '--view', 'quad', '--size', '1600')
if (-not $SkipBlueprint) { $evalArgs += @('--draw', $blueprint) }
$evalArgs += $sourcePath
$evalLines = Invoke-Step -Label 'eval (strict + critique + scene)' -Arguments $evalArgs
$evalLines | Where-Object { $_ -match '^(OK|ERR|WARN|lint\[|diff:|instances:|query:)' } | Select-Object -First 24 | ForEach-Object { Write-Host $_ }

if (-not $SkipViews) {
  $views = @(
    @('iso', 'iso'),
    @('right', 'front'),
    @('left', 'rear'),
    @('front', 'side'),
    @('back', 'side-alt'),
    @('top', 'top')
  )
  foreach ($view in $views) {
    $viewName, $suffix = $view
    $png = Join-Path $RenderDir "$Name-$suffix.png"
    $lines = Invoke-Step -Label "render $viewName -> $png" -Arguments @('render', '--scene', '--out', $png, '--view', $viewName, '--size', '1400', $sourcePath)
    $last = $lines | Select-Object -Last 1
    if ($last) { Write-Host "   $last" }
  }
}

$inspectLines = Invoke-Step -Label 'inspect GLB' -Arguments @('inspect', $glb)
$inspectText = ($inspectLines -join "`n")
$summary = $inspectLines | Where-Object { $_ -match 'WT=' } | Select-Object -First 1
if (-not $summary) { throw 'sculta inspect did not report invariants.' }
Write-Host $summary
if ($summary -notmatch 'WT=ok') { throw "GLB is not watertight: $summary" }
if ($summary -notmatch 'NM=0') { throw "GLB has non-manifold edges: $summary" }
if ($summary -notmatch 'B=0') { throw "GLB has boundary edges: $summary" }

$sizeLine = $inspectLines | Where-Object { $_ -match 'size=\[' } | Select-Object -First 1
if ($sizeLine) { Write-Host "Measured size (metres): $($sizeLine.Trim())" }

Write-Host ''
Write-Host "PASS  $Name" -ForegroundColor Green
Write-Host "  source   : $sourcePath"
Write-Host "  glb      : $glb ($([math]::Round((Get-Item -LiteralPath $glb).Length / 1MB, 2)) MB)"
Write-Host "  quad     : $quad"
if (-not $SkipBlueprint) { Write-Host "  blueprint: $blueprint" }
Write-Host '  Next: inspect each PNG visually; verify length/width/height against the spec sheet.'
