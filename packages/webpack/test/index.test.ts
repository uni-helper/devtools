import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { uniDevtoolsWebpack } from '../src/index.ts'

interface RecordedRule {
  name: string
  testFn?: (file: string) => boolean
}

interface RecordedPlugin {
  name: string
  cls: any
}

function createChainableRecorder() {
  const aliases = new Map<string, string>()
  const rules: RecordedRule[] = []
  const plugins: RecordedPlugin[] = []

  const chainable: any = {
    resolve: {
      alias: {
        set(key: string, value: string) {
          aliases.set(key, value)
          return chainable.resolve.alias
        },
      },
    },
    module: {
      rule(name: string) {
        const rule: any = {
          name,
          use() {
            return {
              loader() {
                return { end: () => chainable }
              },
            }
          },
        }
        rule.test = (fn: (file: string) => boolean) => {
          rules.push({ name, testFn: fn })
          return rule
        }
        return rule
      },
    },
    plugin(name: string) {
      return {
        use(cls: any) {
          plugins.push({ name, cls })
          return chainable
        },
      }
    },
  }

  return { chainable, aliases, rules, plugins }
}

describe('webpack: uniDevtoolsWebpack 开发模式门禁与 sidecar 生命周期', () => {
  const originalEnv = { ...process.env }

  afterEach(() => {
    process.env = { ...originalEnv }
    vi.restoreAllMocks()
  })

  it('非 development 模式原样返回 chainableConfig，不注入也不启动 sidecar', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const tempDir = mkdtempSync(join(tmpdir(), 'uni-devtools-wp-gate-'))
    process.env.UNI_CLI_CONTEXT = tempDir
    try {
      for (const mode of ['production', 'staging', undefined]) {
        if (mode === undefined) delete process.env.NODE_ENV
        else process.env.NODE_ENV = mode

        const recorder = createChainableRecorder()
        expect(uniDevtoolsWebpack(recorder.chainable)).toBe(recorder.chainable)
        expect(recorder.aliases.size).toBe(0)
        expect(recorder.rules).toHaveLength(0)
        expect(recorder.plugins).toHaveLength(0)
        expect(
          existsSync(
            join(tempDir, 'node_modules/.uni-devtools/agent-config.json'),
          ),
        ).toBe(false)
      }
      expect(warn).not.toHaveBeenCalled()
    } finally {
      rmSync(tempDir, { recursive: true, force: true })
    }
  })

  it('development 模式单次构建 done 关闭 sidecar；watch 模式保留至非 watch done', async () => {
    process.env.NODE_ENV = 'development'
    const tempDir = mkdtempSync(join(tmpdir(), 'uni-devtools-wp-dev-'))
    process.env.UNI_CLI_CONTEXT = tempDir
    process.env.UNI_INPUT_DIR = join(tempDir, 'src')
    let doneHook: (() => Promise<void>) | undefined

    try {
      const recorder = createChainableRecorder()
      uniDevtoolsWebpack(recorder.chainable, { port: 0 })

      expect(recorder.aliases.has('virtual:uni-devtools-agent')).toBe(true)
      expect(recorder.aliases.has('@uni-helper/devtools-probes/vue2')).toBe(
        true,
      )
      expect(recorder.rules).toHaveLength(1)
      const waitReady = recorder.plugins.find(
        (plugin) => plugin.name === 'uni-devtools-wait-ready',
      )
      expect(waitReady).toBeDefined()

      let beforeCompileHook: (() => Promise<void>) | undefined
      const compiler: any = {
        watchMode: false,
        hooks: {
          beforeCompile: {
            tapPromise: (_name: string, fn: () => Promise<void>) => {
              beforeCompileHook = fn
            },
          },
          done: {
            tapPromise: (_name: string, fn: () => Promise<void>) => {
              doneHook = fn
            },
          },
        },
      }
      new waitReady!.cls().apply(compiler)

      await beforeCompileHook!()
      const configFile = join(
        tempDir,
        'node_modules/.uni-devtools/agent-config.json',
      )
      expect(existsSync(configFile)).toBe(true)
      const config = JSON.parse(readFileSync(configFile, 'utf-8')) as {
        wsUrl: string
      }
      const port = new URL(config.wsUrl).port
      await expect(fetch(`http://127.0.0.1:${port}/`)).resolves.toBeDefined()

      // watch 模式 done 不关闭 sidecar
      compiler.watchMode = true
      await doneHook!()
      await expect(fetch(`http://127.0.0.1:${port}/`)).resolves.toBeDefined()

      // 非 watch done 关闭 sidecar
      compiler.watchMode = false
      await doneHook!()
      await expect(fetch(`http://127.0.0.1:${port}/`)).rejects.toThrow()
    } finally {
      await doneHook?.().catch(() => {})
      rmSync(tempDir, { recursive: true, force: true })
    }
  })
})
