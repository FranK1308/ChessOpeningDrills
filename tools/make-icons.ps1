# Draws the Drills home-screen icons (knight on green) into icons/.
# Usage: powershell -ExecutionPolicy Bypass -File tools\make-icons.ps1
Add-Type -AssemblyName System.Drawing

$out = Join-Path $PSScriptRoot '..\icons'
New-Item -ItemType Directory -Force $out | Out-Null

function Draw-Icon([int]$size, [string]$name, [double]$glyphScale) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $g.TextRenderingHint = 'AntiAliasGridFit'

  # Background: flat app green (#5cb57f). The phone rounds the corners itself.
  $rect = New-Object System.Drawing.Rectangle 0, 0, $size, $size
  $bg = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 92, 181, 127))
  $g.FillRectangle($bg, $rect)

  # Knight glyph, centered.
  $font = New-Object System.Drawing.Font 'Segoe UI Symbol', ([single]($size * $glyphScale)), ([System.Drawing.FontStyle]::Regular), ([System.Drawing.GraphicsUnit]::Pixel)
  $fmt = New-Object System.Drawing.StringFormat
  $fmt.Alignment = 'Center'
  $fmt.LineAlignment = 'Center'
  $glyph = [string][char]0x265E
  # Flat and bold: a dark knight (#0f1a13), no shadow.
  $dark = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 15, 26, 19))
  $box = New-Object System.Drawing.RectangleF 0, ([single]($size * 0.03)), $size, $size
  $g.DrawString($glyph, $font, $dark, $box, $fmt)

  $bmp.Save((Join-Path $out $name), [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose()
  Write-Host "icons/$name"
}

Draw-Icon 192 'icon-192.png' 0.82
Draw-Icon 512 'icon-512.png' 0.82
Draw-Icon 180 'apple-touch-icon.png' 0.82
Draw-Icon 512 'icon-maskable-512.png' 0.6
