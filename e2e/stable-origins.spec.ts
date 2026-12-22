import { expect, test } from './fixtures'

test('stable origins report their own build and navigation', async ({
  page,
}, testInfo) => {
  test.skip(
    !process.env.GITHUB_ACTIONS || testInfo.project.name !== 'desktop-chromium',
    'Read the public deployment metadata once in GitHub Actions.',
  )
  testInfo.setTimeout(90000)
  for (const [channel, branch, environment, tab] of [
    ['dev-stable', 'dev', 'Developer-Stable', 'Friends'],
    ['eight', 'main', 'Production', 'Cardio'],
  ] as const) {
    const origin = 'https://fitness-app-pwa-' + channel + '.vercel.app'
    const response = await page.request.get(origin + '/build-info.json')
    expect(response.ok()).toBe(true)
    const build = await response.json()
    expect(build.environment).toBe(environment)
    expect(build.gitHash).toMatch(/^[a-f0-9]{7}$/)
    if (process.env.GITHUB_REF === 'refs/heads/' + branch) {
      expect(build.gitHash).toBe(process.env.GITHUB_SHA?.slice(0, 7))
    }
    await page.goto(origin + '/training')
    const nav = page.getByRole('navigation', { name: 'Primary' })
    await expect(nav.getByRole('link', { name: tab })).toBeVisible({
      timeout: 30000,
    })
    const friends = nav.getByRole('link', { name: 'Friends' })
    await expect(friends).toHaveCount(branch === 'dev' ? 1 : 0)
    console.log(origin, build.gitHash, build.environment, tab)
  }
})
