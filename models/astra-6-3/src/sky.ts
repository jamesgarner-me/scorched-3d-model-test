import { clamp, noise3, random, smooth } from './world.ts'

export function paintSky(canvas: HTMLCanvasElement, mars: boolean) {
  const width = 2000,
    height = 1200
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  const rng = random(142),
    noise = noise3(57)
  const image = ctx.createImageData(width / 2, height / 2)
  for (let j = 0; j < height / 2; j++) {
    for (let i = 0; i < width / 2; i++) {
      const x = (i / height) * 2,
        y = (j / height) * 2
      const dust = (s: number) => noise(x * s, y * s, 1.33)
      const v =
        dust(2) * 0.48 +
        dust(5) * 0.24 +
        dust(12) * 0.135 +
        dust(26) * 0.07 +
        dust(52) * 0.045 +
        dust(114) * 0.025
      const nebula = Math.exp(-((y - 0.54 + x * 0.24 + v * 0.31) ** 2) * 32) * (0.45 + v) ** 2
      const halo = Math.exp(-((x - 0.84) ** 2 + (y - 0.66) ** 2) * 3)
      const blue = clamp((1.6 - x) * 0.8 + 0.3 * v)
      const b = ((j * width) / 2 + i) * 4
      image.data[b] = 5 + v * 7 + nebula * (mars ? 101 : 49 - 35 * blue) + halo * (mars ? 60 : 9)
      image.data[b + 1] = 9 + v * 10 + nebula * (mars ? 32 : 24 + 24 * blue) + halo * (mars ? 20 : 39)
      image.data[b + 2] = 24 + v * 17 + nebula * (mars ? 52 : 101) + halo * (mars ? 18 : 86)
      image.data[b + 3] = 255
    }
  }
  ctx.putImageData(image, 0, 0)
  ctx.drawImage(canvas, 0, 0, width / 2, height / 2, 0, 0, width, height)
  for (let k = 0; k < 3100; k++) {
    const x = rng() * width,
      y = rng() * height,
      r = 0.3 + rng() ** 6 * 1.3
    ctx.fillStyle = rng() < 0.4 ? '#94caff' : '#fff'
    ctx.globalAlpha = 0.2 + rng() * 0.74
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
    if (r > 1.46 && rng() < 0.36) {
      const glow = ctx.createRadialGradient(x, y, 0, x, y, 12)
      glow.addColorStop(0, '#d4faff')
      glow.addColorStop(0.18, '#98d4fc77')
      glow.addColorStop(1, '#58afff00')
      ctx.fillStyle = glow
      ctx.fillRect(x - 12, y - 12, 24, 24)
      ctx.fillRect(x - 0.45, y - 8, 0.9, 16)
      ctx.fillRect(x - 7, y - 0.45, 14, 0.9)
    }
  }
  ctx.globalAlpha = 1
}

// A small distant satellite, lit along the same edge as the battlefield.
export function moon(canvas: HTMLCanvasElement) {
  const size = 256,
    ctx = canvas.getContext('2d')!,
    noise = noise3(522)
  const img = ctx.createImageData(size, size)
  for (let i = 0; i < size * size; i++) {
    const x = (i % size) / 128 - 1,
      y = Math.floor(i / size) / 128 - 1
    const z = Math.sqrt(1 - x * x - y * y)
    if (!z) continue
    const n = (s: number) => noise(x * s, y * s, z * s)
    const l =
      smooth(0.02, 0.9, -0.8 * x - 0.4 * y - 0.3 * z) * (0.65 + 0.32 * n(5) + 0.16 * n(17) + 0.1 * n(39)) +
      0.24 * (1 - z) ** 3
    img.data.set([26 + 156 * l, 36 + 179 * l, 75 + 184 * l, 255], i * 4)
  }
  ctx.putImageData(img, 0, 0)
}
