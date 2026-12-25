# Test helper: pastes into the same edit control the messenger uses (RICHEDIT50W) and saves a picture. ASCII only.
# -Mode backup|paste|restore. The clipboard is backed up first and put back afterwards.
param([string]$Mode, [string]$Dir, [int]$Width = 400, [int]$Height = 300)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$C = [Windows.Forms.Clipboard]
if ($Mode -eq 'backup') {
  $o = $C::GetDataObject(); $f = @(); if ($o) { $f = @($o.GetFormats($false)) }
  if (-not $f.Count) { 'empty'; exit }
  if ($C::ContainsFileDropList() -or -not ($C::ContainsText() -or $C::ContainsImage())) { 'other'; exit }
  foreach ($k in 'UnicodeText', 'Rtf', 'Html') { if ($C::ContainsText($k)) { [IO.File]::WriteAllText("$Dir\$k.bak", $C::GetText($k)) } }
  if ($C::ContainsImage()) { $C::GetImage().Save("$Dir\img.bak", [Drawing.Imaging.ImageFormat]::Png) }
  'saved'; exit
}
if ($Mode -eq 'restore') {
  $d = New-Object Windows.Forms.DataObject; $n = 0
  foreach ($k in 'UnicodeText', 'Rtf', 'Html') { if (Test-Path "$Dir\$k.bak") { $d.SetText([IO.File]::ReadAllText("$Dir\$k.bak"), $k); $n++ } }
  if (Test-Path "$Dir\img.bak") { $im = [Drawing.Image]::FromFile("$Dir\img.bak"); $d.SetImage($im); $n++ }
  if ($n) { $C::SetDataObject($d, $true, 20, 100) } else { $C::Clear() }
  'restored'; exit
}
Add-Type -ReferencedAssemblies System.Windows.Forms, System.Drawing -TypeDefinition @'
using System; using System.Drawing; using System.Runtime.InteropServices; using System.Windows.Forms;
public class Edit50 : RichTextBox {
  public static string Dll = "msftedit.dll"; public static IntPtr H;
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr LoadLibrary(string f);
  [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr h, IntPtr dc, uint f);
  protected override CreateParams CreateParams { get { if (H == IntPtr.Zero) H = LoadLibrary(Dll); var p = base.CreateParams; if (H != IntPtr.Zero) p.ClassName = "RICHEDIT50W"; return p; } }
  public Bitmap Shot(Control c) { var b = new Bitmap(c.Width, c.Height); using (var g = Graphics.FromImage(b)) { var dc = g.GetHdc(); PrintWindow(c.Handle, dc, 2); g.ReleaseHdc(dc); } return b; }
}
'@
$own = "${env:ProgramFiles(x86)}\JBEdu Messenger+\msftedit.dll"
if ((Test-Path $own) -and [IntPtr]::Size -eq 4) { [Edit50]::Dll = $own }
$w = New-Object Windows.Forms.Form; $w.Text = 'note test'; $w.ClientSize = New-Object Drawing.Size $Width, $Height; $w.StartPosition = 'Manual'; $w.Location = '40,40'; $w.ShowInTaskbar = $false
$e = New-Object Edit50; $e.Dock = 'Fill'; $e.BorderStyle = 'None'; $e.Font = New-Object Drawing.Font 'Malgun Gothic', 9
$w.Controls.Add($e); $w.Show(); [Windows.Forms.Application]::DoEvents()
$e.Paste(); [Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 300; [Windows.Forms.Application]::DoEvents()
$e.Shot($w).Save("$Dir\paste.png", [Drawing.Imaging.ImageFormat]::Png)
$runs = @(); $p = $null
for ($i = 0; $i -lt $e.TextLength; $i++) { $e.Select($i, 1); $k = '{0},{1},{2},{3},{4}' -f $e.SelectionFont.Bold, $e.SelectionFont.Underline, $e.SelectionColor.ToArgb().ToString('X8').Substring(2), $e.SelectionFont.Size, $e.SelectionFont.Name; if ($k -ne $p) { $runs += @{ k = $k; t = '' }; $p = $k }; $runs[-1].t += $e.SelectedText }
[IO.File]::WriteAllText("$Dir\paste.json", (ConvertTo-Json @{ dll = [Edit50]::Dll; text = $e.Text; runs = $runs } -Depth 4))
$w.Close(); 'pasted'
