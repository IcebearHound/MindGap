// Publish only a checked static tree. No checkout, force push or changes to the main index.
import './publish-check.mjs';
import { mkdtempSync, cpSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const git = (args, opts = {}) =>
  execFileSync('git', args, {
    cwd: root,
    stdio: ['ignore', 'pipe', 'inherit'],
    encoding: 'utf8',
    ...opts,
  }).trim();

const live = process.argv[2] === '--publish';
if (process.argv.length !== (live ? 3 : 2)) throw Error('仅支持 --publish。');
const head = git(['rev-parse', 'HEAD']);
const remote = git(['remote', 'get-url', 'origin']);
if (!/^(https:\/\/github\.com\/|git@github\.com:)IcebearHound\/MindGap(\.git)?$/i.test(remote)) {
  throw Error('发布目标并非知隙的专用仓库。');
}
const build = readFileSync(join(root, 'dist/index.html'), 'utf8').match(
  /name="mindgap-release" content="([0-9a-f]{24})"/,
)?.[1];
if (!build) throw Error('缺少构建版本。');
const pages = 'refs/heads/gh-pages';
let parent;
if (live) {
  if (git(['status', '--porcelain', '--', '.'])) throw Error('请先提交和推送已经验证的客户端改动。');
  const heads = git(['ls-remote', '--heads', 'origin', 'main', 'gh-pages']).split('\n');
  if (!heads.includes(head + '\trefs/heads/main')) throw Error('请先推送 main 或更新本机源码。');
  parent = heads.find((line) => line.endsWith('\t' + pages))?.split('\t')[0];
  if (parent) git(['fetch', '--no-tags', 'origin', pages]);
}
const tmp = mkdtempSync(join(tmpdir(), 'mindgap-pages-'));
try {
  const stage = join(tmp, 'public');
  cpSync(join(root, 'dist'), stage, { recursive: true });
  writeFileSync(join(stage, '.nojekyll'), '', { flag: 'wx' });
  const env = {
    ...process.env,
    GIT_INDEX_FILE: join(tmp, 'pages.index'),
    GIT_DIR: git(['rev-parse', '--absolute-git-dir']),
    GIT_WORK_TREE: stage,
  };
  const local = (...args) => git(['-c', 'core.autocrlf=false', ...args], { cwd: stage, env });
  local('add', '--all', '--force', '.');
  const tree = local('write-tree');
  const files = local('ls-files').split('\n');
  console.log('知隙网页版', build, '· 含 .nojekyll 共', files.length, '个文件。');
  if (live) {
    if (parent && git(['rev-parse', parent + '^{tree}']) === tree) {
      console.log('远端发布分支已是本次构建。');
    } else {
      const commit = local(
        'commit-tree',
        tree,
        ...(parent ? ['-p', parent] : []),
        '-m',
        'Publish MindGap ' + build + ' from ' + head.slice(0, 12),
      );
      git(['push', 'origin', commit + ':' + pages]);
      console.log('已推送静态分支。请核验 Pages 部署和公开入口中的 mindgap-release。');
    }
  } else {
    console.log('仅检查。如需推送，执行 npm run pages -- --publish。');
  }
} finally {
  rmSync(tmp, { force: true, recursive: true });
}
