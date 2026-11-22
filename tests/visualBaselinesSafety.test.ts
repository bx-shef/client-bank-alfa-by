import { describe, expect, it } from 'vitest'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

describe('публикация визуальных эталонов', () => {
  it('передаёт имя ветки в git как данные, не исполняя его', () => {
    const dir = mkdtempSync(join(tmpdir(), 'visual-ref-'))
    try {
      const marker = join(dir, 'executed')
      const log = join(dir, 'git-args')
      // Это допустимое Git имя ветки, но его нельзя вставлять в текст shell-команды.
      const branch = 'safe$(touch${IFS}executed)'
      execFileSync('git', ['check-ref-format', '--branch', branch])
      const workflow = readFileSync('.github/workflows/visual-baselines.yml', 'utf8')
      const section = workflow.split('      - name: Commit\n')[1]
      expect(section).toBeDefined()
      const block = section!.split('        run: |\n')[1]
      expect(block).toBeDefined()
      // GitHub подставляет выражение в run до запуска оболочки. Эмулируем это,
      // чтобы прежняя уязвимая запись действительно исполнила команду из имени ветки.
      const lines = block!.split('\n')
      const nextStep = lines.findIndex(line => line !== '' && !line.startsWith('          '))
      const body = nextStep < 0 ? lines : lines.slice(0, nextStep)
      const script = body.map(line => line.replace(/^ {10}/, '')).join('\n')
        .replaceAll('${{ github.ref_name }}', branch)
      writeFileSync(join(dir, 'git'), '#!/bin/sh\nprintf "%s\\n" "$@" >> "$GIT_CALLS"\n[ "$1" = diff ] && exit 1\nexit 0\n', { mode: 0o755 })
      const result = spawnSync('bash', ['-c', script], {
        cwd: dir,
        encoding: 'utf8',
        env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, TARGET_BRANCH: branch, GIT_CALLS: log }
      })
      expect(result.status, result.stderr).toBe(0)
      expect(existsSync(marker)).toBe(false)
      expect(readFileSync(log, 'utf8').split('\n')).toContain(`HEAD:${branch}`)
      expect(section!.split('        run: |\n')[0]).toMatch(/^ {8}env:\n {10}TARGET_BRANCH: \$\{\{ github\.ref_name \}\}$/m)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
