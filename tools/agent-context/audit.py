"""Index observed Markdown reads and flag suspected leaks in recorded CLI sessions."""

import argparse
from collections import defaultdict
import json
from pathlib import Path
import re

from run import BASE, ROOT, git


def events(path):
    return [json.loads(line) for line in path.read_bytes().splitlines() if line.startswith(b'{')]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('work', type=Path)
    args = parser.parse_args()
    work = args.work.resolve()
    mapping = json.loads((work / 'mapping.json').read_text(encoding='utf-8'))
    docs = [path for path in git(ROOT, 'ls-tree', '-r', '--name-only', BASE).decode().splitlines() if path.endswith('.md')]
    prose = defaultdict(set)
    for doc in docs:
        if doc == 'AGENTS.md':
            continue
        contents = git(ROOT, 'show', f'{BASE}:{doc}').decode('utf-8')
        for line in contents.splitlines():
            if len(line.strip()) >= 55 and not line.startswith(('|', '#', '<')):
                prose[line.strip()].add(doc)

    unique = {line: next(iter(paths)) for line, paths in prose.items() if len(paths) == 1}
    result = {}
    for case, info in mapping.items():
        transcript = work / f'{case}.jsonl'
        if not transcript.exists():
            continue
        root = work / 'checkouts' / case
        initial_root = git(root, 'show', f'{info["commit"]}:AGENTS.md').decode('utf-8').strip()
        prompt = json.loads((work / f'{case}-prompt.json').read_bytes())
        messages = [part.get('text', '') for item in prompt for part in item.get('content', [])]
        opened = defaultdict(set)
        flagged = []
        usage = None
        for event in events(transcript):
            if event['type'] == 'turn.completed':
                usage = event.get('usage')
            if event['type'] != 'item.completed':
                continue
            item = event['item']
            if item['type'] == 'command_execution':
                command = item['command'].replace('\\\\', '/').replace('\\', '/')
                output = item.get('aggregated_output', '').replace('\r\n', '\n')
                if initial_root in output:
                    opened['AGENTS.md'].add(item['id'])
                for line in output.splitlines():
                    line = line.strip()
                    match = re.match(r'^([^:]+\.md):\d+:(.+)', line)
                    if match:
                        doc = match.group(1).replace('\\', '/').removeprefix('./')
                        if doc in docs:
                            opened[doc].add(item['id'])
                    elif line in unique:
                        opened[unique[line]].add(item['id'])
                if (re.search(r'\b(?:SKILL\.md|AGENTS\.override\.md)\b', command, re.I)
                        and not re.search(r'rg\s+--files|git\s+ls-files|Get-ChildItem', command, re.I)):
                    flagged.append(item['id'])
                if str(ROOT).replace('\\', '/').lower() in command.lower() or re.search(r'checkouts/r\d+', command, re.I):
                    flagged.append(item['id'])
            elif item['type'] in {'web_search', 'mcp_tool_call'}:
                flagged.append(item['id'])
        result[case] = {
            'condition': info['condition'],
            'root_reconstructed_in_prompt': any(initial_root in message for message in messages),
            'host_catalog_in_reconstruction': any('<skills_instructions>' in message for message in messages),
            'opened': {doc: sorted(calls) for doc, calls in sorted(opened.items())},
            'possibly_absent': sorted(set(opened) - set(info['text'])),
            'ids_for_manual_review': sorted(set(flagged)),
            'usage': usage,
        }
    (work / 'read-audit.json').write_text(json.dumps(result, indent=2), encoding='utf-8')
    print(f'Indexed {len(result)} transcripts. Review flagged commands and unmatched content reads by hand.')


if __name__ == '__main__':
    main()
