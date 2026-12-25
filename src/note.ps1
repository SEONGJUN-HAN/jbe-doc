# Puts a messenger note on the clipboard as rich text (RTF) plus plain text. ASCII only (Windows PowerShell 5.1, STA).
param([string]$Job)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
$j = [IO.File]::ReadAllText($Job, [Text.Encoding]::UTF8) | ConvertFrom-Json
$d = New-Object Windows.Forms.DataObject
$d.SetData([Windows.Forms.DataFormats]::Rtf, [string]$j.rtf)
$d.SetData([Windows.Forms.DataFormats]::UnicodeText, [string]$j.text)
# Another program may be holding the clipboard: retry for about 2 seconds
[Windows.Forms.Clipboard]::SetDataObject($d, $true, 20, 100)
$back = [Windows.Forms.Clipboard]::GetText([Windows.Forms.TextDataFormat]::Rtf)
if ($back -eq [string]$j.rtf) { 'ok' } else { 'mismatch' }
