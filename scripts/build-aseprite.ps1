$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$out = Join-Path $root 'dist-aseprite'
New-Item -ItemType Directory -Path $out -Force | Out-Null
$zip = Join-Path $out 'Tessera-bridge.zip'
$extension = Join-Path $out 'Tessera-bridge.aseprite-extension'
$files = @((Join-Path $root 'aseprite\package.json'), (Join-Path $root 'aseprite\bridge.lua'), (Join-Path $root 'LICENSE'))
Compress-Archive -LiteralPath $files -DestinationPath $zip -Force
Move-Item -LiteralPath $zip -Destination $extension -Force
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive = [System.IO.Compression.ZipFile]::OpenRead($extension)
try {
  $names = @($archive.Entries | ForEach-Object FullName)
  foreach ($name in @('package.json','bridge.lua','LICENSE')) {
    if ($names -notcontains $name) { throw "Missing package member: $name" }
  }
} finally { $archive.Dispose() }
Write-Output $extension
