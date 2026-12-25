$ErrorActionPreference='Stop'
$root=(Get-Location).Path
$d=Join-Path $env:TEMP ('tessera-release-test-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $d | Out-Null
$bridgeVersion = (Get-Content -LiteralPath (Join-Path $PSScriptRoot '../aseprite/package.json') -Raw | ConvertFrom-Json).version
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
@("Tessera_${version}_x64-setup.exe","Tessera-ai-v$version.zip","Tessera-bridge-v$bridgeVersion.aseprite-extension",'third-party-licenses.zip','SHA256SUMS.txt')|ForEach-Object {[IO.File]::WriteAllText((Join-Path $d $_),'fixture')}
$global:tessTestAssets=@(Get-ChildItem $d -File | ForEach-Object { @{name=$_.Name;size=$_.Length;state='uploaded'} })
function gh {
  $verb=$args[1]
  $s=$global:tessTest
  $s.calls.Add($verb) | Out-Null
  $global:LASTEXITCODE=0
  switch($verb) {
    'view' {
      if(!$s.exists){$global:LASTEXITCODE=1;return}
      $a=if($s.broken){@($global:tessTestAssets|Select-Object -First 2)}else{$global:tessTestAssets}
      @{isDraft=$s.draft;assets=$a;url='https://example.invalid/release'}|ConvertTo-Json -Depth 6 -Compress
    }
    'create' {if($s.fail){$global:LASTEXITCODE=1;return};$s.exists=$true;$s.draft=$true}
    'upload' {if($s.fail){$global:LASTEXITCODE=1;return}}
    'edit' {$s.draft=$false}
    default {throw "unexpected verb $verb"}
  }
}
function Run-Case($name,$exists,$draft,$broken,$fail,$expectedEdit,$expectedError) {
  $global:tessTest=@{exists=$exists;draft=$draft;broken=$broken;fail=$fail;calls=[System.Collections.Generic.List[string]]::new()}
  $thrown=$false;$err=''
  try{ & (Join-Path $root 'scripts/publish-release.ps1') -Tag "v$version" -Repository 'fixture/test' -AssetDirectory $d -NotesFile (Join-Path $root 'RELEASE_NOTES.md') | Out-Null }catch{$thrown=$true;$err=$_.Exception.Message}
  if($thrown -ne $expectedError -or ('edit' -in $global:tessTest.calls) -ne $expectedEdit){throw "FAIL: $name calls=$($global:tessTest.calls -join ',') error=$err"}
  Write-Output "PASS: $name calls=$($global:tessTest.calls -join ',')"
}
Run-Case 'new release' $false $false $false $false $true $false
Run-Case 'resume draft' $true $true $false $false $true $false
Run-Case 'published remains untouched' $true $false $false $false $false $false
Run-Case 'incomplete remote assets block publish' $false $false $true $false $false $true
Run-Case 'upload failure blocks publish' $true $true $false $true $false $true
Run-Case 'create failure blocks publish' $false $false $false $true $false $true

# A missing local Bridge artifact must prevent any publication.
$bridgeFixture = Join-Path $d "Tessera-bridge-v$bridgeVersion.aseprite-extension"
Remove-Item -LiteralPath $bridgeFixture
Run-Case 'missing Bridge blocks publish' $false $false $false $false $false $true
$global:LASTEXITCODE=0

# A missing standalone AI bundle must also block publication.
[IO.File]::WriteAllText($bridgeFixture,'fixture')
Remove-Item -LiteralPath (Join-Path $d "Tessera-ai-v$version.zip")
Run-Case 'missing AI bundle blocks publish' $false $false $false $false $false $true
$global:LASTEXITCODE=0
