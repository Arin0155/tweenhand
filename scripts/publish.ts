// For the maintainer: takes new commits from the private working folder into this public repository. See MAINTAINING.md.
// node scripts/publish.ts             shows what would become public; changes nothing
// node scripts/publish.ts --push      merges it, tests it and pushes it
// node scripts/publish.ts --continue  the same, after a conflict was solved and added with git add
// node scripts/publish.ts --first     once in a new clone: takes the present working version as the one that is already public
import { execFileSync, spawnSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { homedir, tmpdir, userInfo } from 'node:os'
import { dirname, join } from 'node:path'

const root = dirname(import.meta.dirname), go = process.argv.includes('--push'), on = process.argv.includes('--continue')
/** Never public: plans and notes of the working folder, and its own way to start the server. */
const PRIVATE = ['docs/superpowers', '.mcp.json']
/** The last working version that was published, as it became public. It stays on this Mac. */
const LAST = 'refs/publish/last', NEXT = 'refs/publish/next'
const run = (cmd: string, args: string[], o: { env?: NodeJS.ProcessEnv; input?: string | Buffer } = {}) => execFileSync(cmd, args, { cwd: root, maxBuffer: 1e9, env: { ...process.env, ...o.env }, input: o.input ?? '' })
const git = (...args: string[]) => run('git', args).toString().trim()
const ask = (...args: string[]) => { const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1e9 }); return r.status === 0 ? r.stdout.trim() : '' }
function stop(message: string): never {
  console.error(message)
  process.exit(1)
}

const nameAt = (ref: string) => JSON.parse(git('show', `${ref}:package.json`)).name as string
const big = (s: string) => s[0]!.toUpperCase() + s.slice(1)
/** The working version without what is private, and under the public name. Returns its tree. */
function publicTree(from: string): string {
  const index = join(tmpdir(), `publish-${process.pid}.index`), env = { GIT_INDEX_FILE: index }, old = nameAt(from), now = nameAt('HEAD')
  try {
    run('git', ['read-tree', from], { env })
    run('git', ['rm', '-rq', '--cached', '--ignore-unmatch', '--', ...PRIVATE], { env })
    if (old !== now) {
      const renamed = (s: string) => s.replaceAll(old, now).replaceAll(big(old), big(now)).replaceAll(old.toUpperCase(), now.toUpperCase())
      for (const line of run('git', ['ls-files', '-s', '-z'], { env }).toString().split('\0').filter(Boolean)) {
        const [, mode, blob, path] = /^(\d+) (\w+) \d\t(.*)$/s.exec(line)!, bytes = run('git', ['cat-file', 'blob', blob!]), text = bytes.includes(0) ? null : renamed(bytes.toString())
        if (renamed(path!) === path && (text === null || text === bytes.toString())) continue
        const to = text === null ? blob! : run('git', ['hash-object', '-w', '--stdin'], { input: text }).toString().trim()
        run('git', ['update-index', '--force-remove', '--', path!], { env })
        run('git', ['update-index', '--add', '--cacheinfo', `${mode},${to},${renamed(path!)}`], { env })
      }
    }
    return run('git', ['write-tree'], { env }).toString().trim()
  } finally {
    rmSync(index, { force: true })
  }
}
/** Words that must not become public. They are read from this Mac, so that they are not written here. */
const words = [...new Set([homedir(), userInfo().username, ask('config', '--global', '--get', 'user.email'), ask('-C', ask('remote', 'get-url', 'work'), 'config', '--get', 'user.email'), ...ask('config', '--get-all', 'publish.private').split('\n')])].filter((w) => w.length > 3)
function mustBeClean(what: string, text: string) {
  const found = words.filter((w) => text.toLowerCase().includes(w.toLowerCase()))
  if (found.length) stop(`Stopped: ${what} would make this public: ${found.join(', ')}`)
}
const scan = (tree: string) => {
  const found = [...new Set(words.flatMap((w) => ask('grep', '-alFi', '-e', w, tree).split('\n')))].filter(Boolean)
  if (found.length) stop(`Stopped. These files hold your name for this Mac, its folders or your email:\n${found.join('\n').replaceAll(`${tree}:`, '')}`)
}

if (ask('branch', '--show-current') !== 'main') stop('Switch this folder to the branch main first.')
if (process.argv.includes('--first')) {
  git('fetch', '-q', 'work', 'main')
  git('update-ref', LAST, git('commit-tree', publicTree('work/main'), '-m', git('rev-parse', 'work/main')))
  process.exit()
}
if (!on) {
  if (git('status', '--porcelain')) stop('This folder has changes that are not committed. Commit them first; they are published along.')
  git('fetch', '-q', 'work', 'main')
  if (ask('remote', 'get-url', 'origin')) {
    git('fetch', '-q', 'origin', 'main')
    git('merge', '-q', '--ff-only', 'origin/main')
  }
  const work = git('rev-parse', 'work/main'), last = git('rev-parse', LAST), from = git('log', '-1', '--format=%B', last)
  const tree = publicTree(work), news = git('log', '--no-merges', '--format=- %s', `${from}..${work}`), waiting = ask('log', '--oneline', 'origin/main..main')
  if (tree === git('rev-parse', `${last}^{tree}`)) {
    if (!waiting) stop('Nothing new to publish. Is your work committed on the branch main of the working folder?')
  } else {
    scan(tree)
    mustBeClean('the list of changes', news)
    console.log(`New:\n${news}\n\n${git('diff', '--stat', last, tree)}`)
  }
  if (waiting) console.log(`Waiting here:\n${waiting}`)
  if (!go) {
    console.log('\nNothing was changed. To publish it: node scripts/publish.ts --push')
    process.exit()
  }
  if (tree !== git('rev-parse', `${last}^{tree}`)) {
    git('update-ref', NEXT, git('commit-tree', tree, '-p', last, '-m', work))
    const r = spawnSync('git', ['cherry-pick', '--no-commit', NEXT], { cwd: root, encoding: 'utf8' })
    if (r.status !== 0) stop(`These files were changed here and in the working folder:\n${git('diff', '--name-only', '--diff-filter=U')}\nSolve them, add them with git add, then run: node scripts/publish.ts --continue`)
  }
}
if (git('diff', '--name-only', '--diff-filter=U')) stop('There are still conflicts.')

const next = ask('rev-parse', '--verify', '-q', NEXT)
if (next) {
  scan(git('write-tree'))
  const [from, work] = [git('log', '-1', '--format=%B', LAST), git('log', '-1', '--format=%B', next)]
  const test = (cmd: string, ...args: string[]) => {
    const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit' })
    if (r.status !== 0) stop('This failed, so nothing was published. Fix it, add it with git add, then run: node scripts/publish.ts --continue')
  }
  test('npm', 'ci', '--ignore-scripts', '--no-audit', '--no-fund')
  test('npm', 'run', 'typecheck')
  test('npm', 'test')
  if (git('diff', '--cached', '--name-only')) run('git', ['commit', '-q', '-F', '-'], { input: `Update\n\n${git('log', '--no-merges', '--format=- %s', `${from}..${work}`)}\n` })
  git('update-ref', LAST, next)
  git('update-ref', '-d', NEXT)
}
scan('HEAD')
mustBeClean('a commit', git('log', '--format=%B%an%ae%cn%ce', 'origin/main..main'))
execFileSync('git', ['push', 'origin', 'main'], { cwd: root, stdio: 'inherit' })
console.log('Published. Installed copies get it at their next update.')
