"""Collect the real UI records for one build of the 102-question comparison."""
import argparse
from hashlib import sha256
import json
from pathlib import Path

from fieldcheck import run as field
from scope.run import verify
from trial import run as trial
import pwa_upgrade as web

HERE = Path(__file__).resolve().parent
SOURCES = {
    'trial': HERE / 'trial/inputs',
    'holdout': HERE / 'holdout/inputs',
    'fieldcheck': HERE / 'fieldcheck/inputs',
    'scope': HERE / 'scope/inputs',
    'transfer': HERE / 'scope/transfer',
}
REFERENCE = {'baseline': '018fddfb1b9b60806b3a1e5e', 'previous': 'c507920cdbcbb101f33b3be4'}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--build', type=Path, default=HERE.parent / 'dist')
    parser.add_argument('--work', type=Path, required=True)
    parser.add_argument('--role', choices=[*REFERENCE, 'current'], default='current')
    parser.add_argument('--suite', choices=SOURCES, action='append',
                        help='Collect one complete set at a time. Default: all five.')
    parser.add_argument('--release', help='Optionally pin the expected current build identifier.')
    args = parser.parse_args()
    build = web.Build(args.build, 'local')
    role, suites = args.role, list(dict.fromkeys(args.suite or SOURCES))
    if role in REFERENCE and build.release != REFERENCE[role]:
        raise SystemExit('Unexpected historical build: ' + build.release)
    if role == 'current' and build.release in REFERENCE.values():
        raise SystemExit('Use --role for archived reference versions.')
    if args.release and args.release != build.release:
        raise SystemExit('Unexpected source build: ' + build.release)
    for suite in suites:
        target = args.work / suite / role
        if target.exists():
            raise SystemExit(f'Use a new output directory. Already present: {target}')
    print(role, build.release, flush=True)
    web.SCOPE = '/'
    failures = []
    with web.local_site(build) as server:
        for suite in suites:
            source = SOURCES[suite]
            target = args.work / suite / role
            raw = (source / 'cases.json').read_bytes()
            print(suite, 'cases SHA-256:', sha256(raw).hexdigest(), flush=True)
            options = ['--port', str(server.server_port), '--release', build.release, '--output', str(target)]
            if suite == 'fieldcheck':
                field.main(options)
            else:
                trial.main(options, folder=source)
            failed = verify(target, json.loads(raw), build.release)
            failures.extend(f'{suite}-{key}' for key in failed)
    if failures:
        print('Review:', ', '.join(failures))
        if role == 'current':
            raise SystemExit('Evidence review needed before release.')
    print('Captured', len(suites), 'sets. Review answer content separately from source coverage.')


if __name__ == '__main__':
    main()
