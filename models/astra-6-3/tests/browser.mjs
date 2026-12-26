import { chromium } from 'playwright'
import { existsSync } from 'node:fs'

export async function launch(width = 1440, height = 900) {
  const mac = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || (existsSync(mac) ? mac : undefined),
    args: ['--enable-unsafe-swiftshader'],
  })
  const page = await browser.newPage({ viewport: { width, height } })
  const errors = []
  page.on('pageerror', (e) => {
    console.error(e)
    errors.push(e)
  })
  page.on('console', (msg) => {
    if (['error', 'warning'].includes(msg.type())) console.log(msg.text().slice(0, 500))
  })
  return { browser, page, errors }
}
