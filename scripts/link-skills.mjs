#!/usr/bin/env node
/**
 * このリポジトリのスキルとエージェントを、利用者の Claude Code（~/.claude/skills, ~/.claude/agents）へ
 * シンボリックリンクする。リポジトリで直したものが、そのまま手元で効く。
 * 既にある同名のものがこのリポジトリを指していなければ、触らずに衝突として報告する。
 * このリポジトリを指しているのに、指す先がもう無いリンク（改名・削除の名残）は外す。
 */
import { existsSync, lstatSync, mkdirSync, readdirSync, readlinkSync, symlinkSync, unlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
const claudeDir = process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude');

const entries = [
  ...readdirSync(join(repo, 'skills')).map((name) => ({ source: join(repo, 'skills', name), target: join(claudeDir, 'skills', name) })),
  ...readdirSync(join(repo, 'agents'))
    .filter((name) => name.endsWith('.md'))
    .map((name) => ({ source: join(repo, 'agents', name), target: join(claudeDir, 'agents', name) })),
];

const results = entries.map(({ source, target }) => {
  mkdirSync(join(target, '..'), { recursive: true });
  const present = existsSync(target) || (() => { try { lstatSync(target); return true; } catch { return false; } })();
  if (!present) {
    symlinkSync(source, target);
    return { target, status: 'linked' };
  }
  const isLink = lstatSync(target).isSymbolicLink();
  if (isLink && readlinkSync(target) === source) return { target, status: 'already-linked' };
  return { target, status: 'conflict', detail: isLink ? `別の場所を指している: ${readlinkSync(target)}` : '実体のファイルがある' };
});

const stale = ['skills', 'agents'].flatMap((kind) => {
  const dir = join(claudeDir, kind);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .map((name) => join(dir, name))
    .filter((path) => {
      if (!lstatSync(path).isSymbolicLink()) return false;
      const target = readlinkSync(path);
      return target.startsWith(`${repo}/`) && !existsSync(target);
    })
    .map((path) => {
      unlinkSync(path);
      return { target: path, status: 'removed-stale' };
    });
});
results.push(...stale);

process.stdout.write(`${JSON.stringify(results, null, 2)}\n`);
if (results.some((r) => r.status === 'conflict')) process.exitCode = 1;
