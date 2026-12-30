import process from 'node:process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  getProjectRoot,
  isInsideProjectRoot,
  openInEditor,
} from '../src/devframe.ts'

describe('getProjectRoot & isInsideProjectRoot', () => {
  const originalEnv = { ...process.env }

  beforeEach(() => {
    process.env = { ...originalEnv }
  })

  afterEach(() => {
    process.env = { ...originalEnv }
  })

  it('优先使用 UNI_CLI_CONTEXT 作为项目根', () => {
    process.env.UNI_CLI_CONTEXT = '/custom/project/root'
    expect(getProjectRoot()).toBe('/custom/project/root')
  })

  it('在 UNI_INPUT_DIR 以 /src 结尾时项目根为其父目录', () => {
    delete process.env.UNI_CLI_CONTEXT
    process.env.UNI_INPUT_DIR = '/custom/project/src'
    expect(getProjectRoot()).toBe('/custom/project')
  })

  it('无 UNI_INPUT_DIR 时退回到 process.cwd()', () => {
    delete process.env.UNI_CLI_CONTEXT
    delete process.env.UNI_INPUT_DIR
    expect(getProjectRoot()).toBe(process.cwd())
  })

  it('isInsideProjectRoot 允许项目根内文件', () => {
    const root = '/my/project'
    expect(isInsideProjectRoot('/my/project/src/components/A.vue', root)).toBe(
      true,
    )
    expect(isInsideProjectRoot('/my/project/package.json', root)).toBe(true)
  })

  it('isInsideProjectRoot 拒绝越界路径', () => {
    const root = '/my/project'
    expect(isInsideProjectRoot('/etc/passwd', root)).toBe(false)
    expect(isInsideProjectRoot('/my/other-project/file.vue', root)).toBe(false)
    expect(isInsideProjectRoot(resolve(root, '../../etc/passwd'), root)).toBe(
      false,
    )
  })
})

describe('openInEditor', () => {
  const originalEnv = { ...process.env }

  beforeEach(() => {
    process.env = { ...originalEnv }
    delete process.env.UNI_CLI_CONTEXT
    delete process.env.UNI_INPUT_DIR
    delete process.env.LAUNCH_EDITOR
  })

  afterEach(() => {
    process.env = { ...originalEnv }
  })

  it('文件不存在时立即返回 ok:false，不挂起', async () => {
    const result = await openInEditor({ file: 'missing-file-xyz.vue' })
    expect(result.ok).toBe(false)
    expect(result.error).toContain('File does not exist')
  })

  it('越界路径拒绝打开', async () => {
    await expect(
      openInEditor({ file: '../../../../etc/passwd' }),
    ).rejects.toThrow(/Forbidden/)
  })

  it('LAUNCH_EDITOR 指向不存在的命令时返回配置提示', async () => {
    process.env.LAUNCH_EDITOR = '__uni_devtools_missing_editor__'
    const result = await openInEditor({
      file: resolve(process.cwd(), 'package.json'),
    })
    expect(result.ok).toBe(false)
    expect(result.error).toContain('Editor not configured')
  })

  it('LAUNCH_EDITOR 可用时立即返回 ok:true（不等待编辑器进程退出）', async () => {
    const trueBin =
      process.platform === 'win32'
        ? 'cmd'
        : existsSync('/usr/bin/true')
          ? '/usr/bin/true'
          : '/bin/true'
    process.env.LAUNCH_EDITOR = trueBin
    const result = await openInEditor({
      file: `${resolve(process.cwd(), 'package.json')}:1:2`,
    })
    expect(result).toEqual({ ok: true })
  })
})
