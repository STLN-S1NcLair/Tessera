param([Parameter(Mandatory)][string]$Destination)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$skill = Join-Path $root '.agents/skills/tessera'
$dest = [IO.Path]::GetFullPath($Destination)
if (Test-Path -LiteralPath $dest) { throw 'AI archive already exists' }
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$files = @('SKILL.md','README.md','scripts/schema.mjs','scripts/transport.mjs','scripts/tessera-cli.mjs','scripts/tessera-mcp.mjs')
foreach ($file in $files) {
  if (!(Test-Path -LiteralPath (Join-Path $skill $file) -PathType Leaf)) { throw "Missing AI file: $file" }
}
$archive = [IO.Compression.ZipFile]::Open($dest,[IO.Compression.ZipArchiveMode]::Create)
try {
  foreach ($file in $files) {
    [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,(Join-Path $skill $file),"tessera/$file") | Out-Null
  }
  [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,(Join-Path $root 'LICENSE'),'tessera/LICENSE') | Out-Null
} finally { $archive.Dispose() }
$archive = [IO.Compression.ZipFile]::OpenRead($dest)
try {
  $expected = @($files | ForEach-Object { "tessera/$_" }) + @('tessera/LICENSE')
  if ($archive.Entries.Count -ne $expected.Count) { throw 'Unexpected AI archive entry count' }
  foreach ($name in $expected) {
    $entry = $archive.GetEntry($name)
    if (!$entry -or $entry.Length -le 0) { throw "Missing or empty archive entry: $name" }
  }
} finally { $archive.Dispose() }
Write-Output "Verified AI archive: $dest"
