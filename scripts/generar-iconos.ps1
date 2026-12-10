# Genera los íconos PNG de la app (192 y 512 px) con el mismo diseño de public/icono.svg.
Add-Type -AssemblyName System.Drawing

function New-Icono([int]$tam, [string]$ruta) {
  $bmp = New-Object System.Drawing.Bitmap $tam, $tam
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.Clear([System.Drawing.Color]::FromArgb(255, 15, 118, 110))
  $e = $tam / 512.0
  $blanco = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::White)
  $g.FillRectangle($blanco, [single](116 * $e), [single](170 * $e), [single](280 * $e), [single](190 * $e))
  $lapiz = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(255, 15, 118, 110)), ([single](22 * $e))
  $lapiz.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
  $puntos = @(
    (New-Object System.Drawing.PointF ([single](116 * $e)), ([single](190 * $e))),
    (New-Object System.Drawing.PointF ([single](256 * $e)), ([single](290 * $e))),
    (New-Object System.Drawing.PointF ([single](396 * $e)), ([single](190 * $e)))
  )
  $g.DrawLines($lapiz, $puntos)
  $bmp.Save($ruta, [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose()
}

$publico = Join-Path $PSScriptRoot '..\public'
New-Icono 192 (Join-Path $publico 'icono-192.png')
New-Icono 512 (Join-Path $publico 'icono-512.png')
Write-Output 'Iconos generados.'
