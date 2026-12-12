import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const tls = process.platform === 'win32' ? ['-c', 'http.sslBackend=schannel'] : [];
const git = (cwd, ...args) => run('git', [...tls, '-c', 'core.autocrlf=false', ...args], {
  cwd, timeout: 120_000, windowsHide: true, maxBuffer: 1024 * 1024,
  env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
});

export async function publishPlatformIOArchives(repo, branch, projects, site) {
  const temp = await mkdtemp(path.join(tmpdir(), 'ditronix-platformio-'));
  const checkout = path.join(temp, 'source');
  try {
    await git(temp, 'clone', '--depth', '1', '--filter=blob:none', '--no-checkout',
      '--single-branch', '--branch', branch, 'https://github.com/DitroniX/' + repo + '.git', checkout);
    await git(checkout, 'sparse-checkout', 'set', '--cone', '--', ...projects.keys());
    await git(checkout, 'checkout', '--quiet');
    const { stdout } = await git(checkout, 'rev-parse', 'HEAD');
    const revision = stdout.trim();
    for (const [folder, project] of projects) {
      const name = path.posix.basename(folder);
      const url = project.route + encodeURIComponent(name + '.zip');
      const output = path.resolve(site, '.' + decodeURIComponent(url));
      try {
        await mkdir(path.dirname(output), { recursive: true });
        const archive = path.join(temp, 'project.zip');
        await git(checkout, 'archive', '--format=zip', '--prefix=' + name + '/', '--output=' + archive, revision + ':' + folder);
        await copyFile(archive, output);
        project.archive = url;
        project.revision = revision;
      } catch (error) {
        console.warn('Could not package ' + repo + '/' + folder + ': ' + error.message);
      }
    }
  } catch (error) {
    console.warn('Could not prepare PlatformIO projects in ' + repo + ': ' + error.message);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
