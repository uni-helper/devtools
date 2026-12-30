import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { afterEach, describe, expect, it } from 'vitest'
import { build } from 'vite'
import { UniDevtoolsPlugin } from '../src/index.ts'

describe('vite: UniDevtoolsPlugin 开发模式门禁与生命周期', () => {
  const originalEnv = { ...process.env }

  afterEach(() => {
    process.env = { ...originalEnv }
  })

  it('非 development 模式不注入、不挂载 Inspect', () => {
    process.env.NODE_ENV = 'staging'
    const plugins = UniDevtoolsPlugin()
    expect(plugins.map((plugin) => plugin.name)).toEqual([
      'uni-devtools-vite',
      'uni-devtools-instrument',
    ])

    const core = plugins[0]!
    expect(
      (core.config as (config: { root: string }) => unknown)({ root: '/tmp' }),
    ).toBeUndefined()
    expect(
      (core.transform as (code: string, id: string) => unknown)(
        'const a = 1',
        '/project/src/main.ts',
      ),
    ).toBeNull()
    expect(
      (plugins[1]!.transform as (code: string, id: string) => unknown)(
        'const a = 1',
        '/project/src/App.vue',
      ),
    ).toBeNull()
  })

  it('development 模式 closeBundle 在非 watch 关闭 sidecar，watch 模式保留至 closeWatcher', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'uni-devtools-vite-life-'))
    process.env.NODE_ENV = 'development'
    process.env.UNI_CLI_CONTEXT = tempDir
    process.env.UNI_INPUT_DIR = join(tempDir, 'src')
    const plugins = UniDevtoolsPlugin({ port: 0 })
    const core = plugins.find((plugin) => plugin.name === 'uni-devtools-vite')!

    try {
      ;(core.configResolved as (config: { root: string }) => void)({
        root: tempDir,
      })
      const loaded = (await (core.load as (id: string) => Promise<string>)(
        '\0virtual:uni-devtools-agent',
      )) as string
      const match = loaded.match(/"wsUrl":\s*"([^"]+)"/)
      expect(match).toBeTruthy()
      const port = new URL(match![1]!).port

      await expect(fetch(`http://127.0.0.1:${port}/`)).resolves.toBeDefined()

      // watch 模式 closeBundle 不关闭 sidecar
      await (
        core.closeBundle as (this: {
          meta: { watchMode: boolean }
        }) => Promise<void>
      ).call({ meta: { watchMode: true } })
      await expect(fetch(`http://127.0.0.1:${port}/`)).resolves.toBeDefined()

      // closeWatcher 关闭 sidecar
      await (
        core.closeWatcher as (this: {
          meta: { watchMode: boolean }
        }) => Promise<void>
      ).call({ meta: { watchMode: true } })
      await expect(fetch(`http://127.0.0.1:${port}/`)).rejects.toThrow()
    } finally {
      await (
        core.closeWatcher as (this: {
          meta: { watchMode: boolean }
        }) => Promise<void>
      )
        .call({ meta: { watchMode: true } })
        .catch(() => {})
      rmSync(tempDir, { recursive: true, force: true })
    }
  })

  it('development 模式非 watch closeBundle 立即关闭 sidecar', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'uni-devtools-vite-close-'))
    process.env.NODE_ENV = 'development'
    process.env.UNI_CLI_CONTEXT = tempDir
    process.env.UNI_INPUT_DIR = join(tempDir, 'src')
    const plugins = UniDevtoolsPlugin({ port: 0 })
    const core = plugins.find((plugin) => plugin.name === 'uni-devtools-vite')!

    try {
      ;(core.configResolved as (config: { root: string }) => void)({
        root: tempDir,
      })
      const loaded = (await (core.load as (id: string) => Promise<string>)(
        '\0virtual:uni-devtools-agent',
      )) as string
      const port = new URL(loaded.match(/"wsUrl":\s*"([^"]+)"/)![1]!).port

      await expect(fetch(`http://127.0.0.1:${port}/`)).resolves.toBeDefined()
      await (
        core.closeBundle as (this: {
          meta: { watchMode: boolean }
        }) => Promise<void>
      ).call({ meta: { watchMode: false } })
      await expect(fetch(`http://127.0.0.1:${port}/`)).rejects.toThrow()
    } finally {
      await (
        core.closeWatcher as (this: {
          meta: { watchMode: boolean }
        }) => Promise<void>
      )
        .call({ meta: { watchMode: true } })
        .catch(() => {})
      rmSync(tempDir, { recursive: true, force: true })
    }
  })

  it('Inspect 输出目录在 configResolved 时按工程根解析，并写入工程内', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'uni-devtools-vite-inspect-'))
    writeFileSync(join(tempDir, 'index.js'), 'export const answer = 42\n')

    // 构造插件时尚未设置 UNI_INPUT_DIR（模拟 uni 插件在 config 阶段才写入）
    process.env.NODE_ENV = 'development'
    delete process.env.UNI_CLI_CONTEXT
    delete process.env.UNI_INPUT_DIR
    const plugins = UniDevtoolsPlugin({ port: 0 })
    const core = plugins.find((plugin) => plugin.name === 'uni-devtools-vite')!

    process.env.UNI_CLI_CONTEXT = tempDir
    process.env.UNI_INPUT_DIR = join(tempDir, 'src')

    try {
      await build({
        root: tempDir,
        configFile: false,
        logLevel: 'silent',
        plugins,
        build: {
          write: false,
          rollupOptions: { input: join(tempDir, 'index.js') },
        },
      })
      expect(
        existsSync(
          join(tempDir, 'node_modules/.uni-devtools/inspect/index.html'),
        ),
      ).toBe(true)
    } finally {
      await (
        core.closeWatcher as (this: {
          meta: { watchMode: boolean }
        }) => Promise<void>
      )
        .call({ meta: { watchMode: true } })
        .catch(() => {})
      rmSync(tempDir, { recursive: true, force: true })
    }
  })
})
