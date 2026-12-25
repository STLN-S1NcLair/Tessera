param(
  [Parameter(Mandatory)][ValidatePattern('^v[0-9]+\.[0-9]+\.[0-9]+$')][string]$Tag,
  [Parameter(Mandatory)][string]$Repository,
  [string]$AssetDirectory = 'release-files',
  [string]$NotesFile = 'RELEASE_NOTES.md'
)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
$assets = @(Get-ChildItem -LiteralPath $AssetDirectory -File)
$bridgeVersion = (Get-Content -LiteralPath (Join-Path $PSScriptRoot '../aseprite/package.json') -Raw | ConvertFrom-Json).version
if ($bridgeVersion -notmatch '^\d+\.\d+\.\d+$') { throw 'Invalid Bridge version' }
$expected = @("Tessera_$($Tag.Substring(1))_x64-setup.exe", "Tessera-bridge-v$bridgeVersion.aseprite-extension", "Tessera-ai-$Tag.zip", 'third-party-licenses.zip', 'SHA256SUMS.txt')
if ($assets.Count -ne $expected.Count -or @($assets | Where-Object { $_.Name -notin $expected -or $_.Length -le 0 }).Count -gt 0) { throw 'Incomplete or unexpected release assets' }
$assetPaths = @($assets | ForEach-Object FullName)
$existingJson = gh release view $Tag --repo $Repository --json isDraft,assets 2>$null
if ($LASTEXITCODE -eq 0) {
  $existing = $existingJson | ConvertFrom-Json
  if (!$existing.isDraft) {
    Write-Output "Release $Tag is already published; leaving it unchanged."
    return
  }
  gh release upload $Tag @assetPaths --clobber --repo $Repository
  if ($LASTEXITCODE -ne 0) { throw 'Draft asset upload failed' }
} else {
  $notes = Get-Content -LiteralPath $NotesFile -Raw -Encoding UTF8
  if ([string]::IsNullOrWhiteSpace($notes)) { throw 'Missing release notes' }
  gh release create $Tag @assetPaths --draft --verify-tag --title "Tessera $Tag" --notes $notes --generate-notes --repo $Repository
  if ($LASTEXITCODE -ne 0) { throw 'Draft creation failed' }
}
$draftJson = gh release view $Tag --repo $Repository --json isDraft,assets
if ($LASTEXITCODE -ne 0) { throw 'Unable to verify draft assets' }
$draft = $draftJson | ConvertFrom-Json
if (!$draft.isDraft) { throw 'Expected a draft before publication' }
if (@($draft.assets).Count -ne $expected.Count) { throw 'Unexpected number of draft assets' }
foreach ($asset in $assets) {
  $match = @($draft.assets | Where-Object { $_.name -eq $asset.Name -and $_.size -eq $asset.Length -and $_.state -eq 'uploaded' })
  if ($match.Count -ne 1) { throw "Asset verification failed: $($asset.Name)" }
}
gh release edit $Tag --draft=false --repo $Repository
if ($LASTEXITCODE -ne 0) { throw 'Release publication failed' }
$published = gh release view $Tag --repo $Repository --json isDraft,url
if ($LASTEXITCODE -ne 0) { throw 'Unable to verify publication' }
$release = $published | ConvertFrom-Json
if ($release.isDraft) { throw 'Release remains a draft' }
Write-Output "Published $($release.url)"
