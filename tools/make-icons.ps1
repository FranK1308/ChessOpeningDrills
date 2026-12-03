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

  # Background: diagonal green gradient.
  $rect = New-Object System.Drawing.Rectangle 0, 0, $size, $size
  $top = [System.Drawing.Color]::FromArgb(255, 58, 145, 94)
  $bottom = [System.Drawing.Color]::FromArgb(255, 34, 98, 61)
  $bg = New-Object System.Drawing.Drawing2D.LinearGradientBrush $rect, $top, $bottom, 60
  $g.FillRectangle($bg, $rect)

  # Knight glyph, centered.
  $font = New-Object System.Drawing.Font 'Segoe UI Symbol', ([single]($size * $glyphScale)), ([System.Drawing.FontStyle]::Regular), ([System.Drawing.GraphicsUnit]::Pixel)
  $fmt = New-Object System.Drawing.StringFormat
  $fmt.Alignment = 'Center'
  $fmt.LineAlignment = 'Center'
  $glyph = [string][char]0x265E
  $shadow = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(60, 0, 0, 0))
  $white = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 250, 248, 242))
  $off = [single]($size * 0.012)
  $box = New-Object System.Drawing.RectangleF 0, ([single]($size * 0.02)), $size, $size
  $shadowBox = New-Object System.Drawing.RectangleF $off, ([single]($size * 0.02 + $off * 2)), $size, $size
  $g.DrawString($glyph, $font, $shadow, $shadowBox, $fmt)
  $g.DrawString($glyph, $font, $white, $box, $fmt)

  $bmp.Save((Join-Path $out $name), [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose()
  Write-Host "icons/$name"
}

Draw-Icon 192 'icon-192.png' 0.72
Draw-Icon 512 'icon-512.png' 0.72
Draw-Icon 180 'apple-touch-icon.png' 0.72
Draw-Icon 512 'icon-maskable-512.png' 0.52
