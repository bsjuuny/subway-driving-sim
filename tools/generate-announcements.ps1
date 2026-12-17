$ErrorActionPreference = 'Stop'
$assetDirectory = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../assets'))
$announcements = Get-Content -LiteralPath (Join-Path $assetDirectory 'announcements.json') -Raw -Encoding utf8 | ConvertFrom-Json
$speaker = New-Object -ComObject SAPI.SpVoice
$installed = $speaker.GetVoices()
$koreanVoice = $null
for ($voiceIndex = 0; $voiceIndex -lt $installed.Count; $voiceIndex++) {
  $candidate = $installed.Item($voiceIndex)
  if ($candidate.GetDescription() -match 'Heami') { $koreanVoice = $candidate; break }
}
if ($null -eq $koreanVoice) { throw 'Microsoft Heami Desktop Korean voice must already be installed. Existing WAV assets can be used without regeneration.' }
$speaker.Voice = $koreanVoice
$speaker.Rate = -1
$speaker.Volume = 90
foreach ($entry in $announcements.PSObject.Properties) {
  $stream = New-Object -ComObject SAPI.SpFileStream
  try {
    $stream.Format.Type = 22 # 22.05 kHz, 16-bit, mono PCM
    $stream.Open((Join-Path $assetDirectory $entry.Value.file), 3, $false)
    $speaker.AudioOutputStream = $stream
    $null = $speaker.Speak($entry.Value.text)
  } finally { $stream.Close() }
  Write-Output $entry.Value.file
}
