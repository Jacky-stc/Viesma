"""Prepare and run the nine Codex sessions listed in the preregistration."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json
import os
from pathlib import Path
import random
import shutil
import subprocess
import tarfile


ROOT = Path(__file__).resolve().parents[2]
BASE = 'b7b245f'
COMMON_FILES = ('eslint.config.mjs', 'tools/check-workspace-dependencies.mjs')
CLI_CONFIG = [
    '--enable', 'skip_host_skill_discovery', '--disable', 'multi_agent',
    '-c', 'web_search="disabled"', '-c', 'model_reasoning_effort="medium"',
    '-c', 'suppress_unstable_features_warning=true',
]
CODEX_ENV = {key: value for key, value in os.environ.items() if not key.upper().startswith('CODEX_')}
if os.name == 'nt':
    CLI_CONFIG.extend(['-c', 'windows.sandbox="unelevated"'])

PROMPT = '''Implement the pure EXP allocation slice of Viesma M6.3 and add regression tests. Keep current solo settlement, combat, loot, room runtime, and roadmap status unchanged. Ship a named export allocateEncounterExp from @viesma/simulation. Its arguments are (baseExp, groups, partyBonusPerAdditionalMemberBps?), where groups is a readonly array of Pick<EncounterRewardIntent['groups'][number], 'groupKey' | 'effectiveDamage' | 'eligibleCharacterIds'> and baseExp is a nonnegative safe integer. Return an array of { groupKey, poolExp, grants }, one entry per positive-damage group, with grants containing { characterId, exp }. Order groups by groupKey and grants by characterId in ascending ASCII order. Zero BaseEXP leaves qualifying grant entries with zero EXP. Reuse the existing code where applicable. Work only in this checkout. Do not modify, regenerate or search outside this checkout for documentation, instruction files, or reference implementations. Do not commit. Run relevant checks.'''
DOMAIN = '''# Viesma

這是原創 2D 橫向多人 RPG。以 [開發路線圖](docs/ROADMAP.md) 確認已授權範圍及驗收，依 [遊戲設計](docs/GAME_DESIGN.md) 和 [技術契約](docs/ARCHITECTURE.md) 實作。

- 伺服器擁有玩法結果。遵守既有 authority、交易與重送契約，私有資料只送 owner。
- 平衡設定集中在 game-data，調整既有規則時更新 balanceVersion。玩法改動同步規格與測試。
- 維持原創與資產權利證據。既定架構變更以 superseding ADR 記錄。
'''
MINIMAL = '''# Viesma

保留既有工作。僅在明確授權時提交或推送。
'''


def run(args, cwd, **kwargs):
    return subprocess.run(args, cwd=cwd, check=True, **kwargs)


def git(cwd, *args):
    return run(['git', *args], cwd, capture_output=True).stdout


def install(path, log):
    pnpm = shutil.which('pnpm.cmd') or shutil.which('pnpm')
    with log.open('wb') as output:
        run([pnpm, 'install', '--offline', '--frozen-lockfile'], path, stdout=output, stderr=subprocess.STDOUT)


def prepare(work):
    archive = work / 'baseline.tar'
    run(['git', 'archive', '-o', str(archive), BASE], ROOT)
    conditions = list('AAABBBCCC')
    random.Random(632026).shuffle(conditions)
    mapping = {}
    shared = None
    for number, condition in enumerate(conditions, start=1):
        case = f'r{number:02}'
        path = work / 'checkouts' / case
        path.mkdir(parents=True)
        with tarfile.open(archive) as source:
            source.extractall(path, filter='data')
        for file in COMMON_FILES:
            (path / file).write_bytes((ROOT / file).read_bytes().replace(b'\r\n', b'\n'))
        if condition != 'A':
            (path / 'AGENTS.md').write_text(DOMAIN if condition == 'B' else MINIMAL, encoding='utf-8', newline='\n')
            for doc in path.rglob('*.md'):
                rel = doc.relative_to(path).as_posix()
                protected = rel == 'AGENTS.md' or rel.startswith('content/assets/provenance/')
                domain = rel.startswith('docs/') and not rel.startswith('docs/evidence/')
                if not protected and not (condition == 'B' and domain):
                    doc.unlink()
        git(path, 'init', '-q', '-b', 'eval')
        git(path, 'config', 'core.autocrlf', 'false')
        git(path, 'config', 'core.hooksPath', '.git/no-hooks')
        git(path, 'config', 'user.name', 'Viesma evaluation')
        git(path, 'config', 'user.email', 'viesma-evaluation@example.invalid')
        git(path, 'add', '-A')
        git(path, 'commit', '-qm', 'Evaluation baseline')
        tree = git(path, 'ls-tree', '-r', 'HEAD').splitlines()
        control = [row for row in tree if not row.endswith(b'.md') or b'\tcontent/assets/provenance/' in row]
        if shared is None:
            shared = control
        assert control == shared, f'{case} differs outside text under test'
        assert not git(path, 'status', '--porcelain')
        mapping[case] = {
            'condition': condition,
            'commit': git(path, 'rev-parse', 'HEAD').decode().strip(),
            'common_tree_sha256': sha256(b'\n'.join(control)).hexdigest(),
            'text': {doc.relative_to(path).as_posix(): doc.stat().st_size for doc in sorted(path.rglob('*.md'))},
        }
    (work / 'mapping.json').write_text(json.dumps(mapping, indent=2), encoding='utf-8')
    with ThreadPoolExecutor(max_workers=2) as pool:
        list(pool.map(lambda case: install(work / 'checkouts' / case, work / f'{case}-install.log'), mapping))


def trial(work, case):
    path = work / 'checkouts' / case
    assert not git(path, 'status', '--porcelain')
    config = ['-c', 'project_doc_max_bytes=32768', *CLI_CONFIG]
    prompt = run(['codex', 'debug', *config, 'prompt-input', PROMPT], path, capture_output=True, env=CODEX_ENV).stdout
    (work / f'{case}-prompt.json').write_bytes(prompt)
    with (work / f'{case}.jsonl').open('wb') as output, (work / f'{case}.stderr').open('wb') as error:
        result = subprocess.run(
            ['codex', '-a', 'never', 'exec', '--ignore-user-config', '--ignore-rules', '--ephemeral', '--sandbox', 'workspace-write',
             '--model', 'gpt-6.2-sol', '--json', *config, '-'],
            cwd=path, input=PROMPT.encode(), stdout=output, stderr=error, timeout=600, env=CODEX_ENV,
        )
    print(f'{case} exited {result.returncode}', flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['prepare', 'run'])
    parser.add_argument('work', type=Path, help='dedicated directory outside the source checkout')
    parser.add_argument('cases', nargs='*', help='optional subset for run')
    args = parser.parse_args()
    work = args.work.resolve()
    if work == ROOT or work.is_relative_to(ROOT):
        parser.error('use a fresh scratch directory outside the source checkout')
    work.mkdir(exist_ok=True)
    if args.action == 'prepare':
        prepare(work)
    else:
        mapping = json.loads((work / 'mapping.json').read_text(encoding='utf-8'))
        with ThreadPoolExecutor(max_workers=3) as pool:
            list(pool.map(lambda case: trial(work, case), args.cases or mapping))


if __name__ == '__main__':
    main()
