"""Windows: verify real UDP families without resolving or unmasking mDNS names.

Run with py -B tests/wifi_families.py. Only the two test peers exchange codes.
No network service, media permissions, browser flags or host changes required.
"""
import argparse
from contextlib import closing
import ctypes
import json
import os
from pathlib import Path
import socket
import subprocess
import sys

from playwright.sync_api import sync_playwright

from wifi_smoke import endpoint, pair, sources, verify


# Scope the query to this temporary Chrome's PIDs and candidate ports. Only
# address-family labels leave PowerShell; no names or addresses are returned.
SOCKETS = """
$ErrorActionPreference = 'Stop'
$spec = [Console]::In.ReadToEnd() | ConvertFrom-Json
$rows = Get-NetUDPEndpoint -OwningProcess $spec.pids -LocalPort $spec.ports -ErrorAction SilentlyContinue |
    ForEach-Object {
        $family = if ($_.LocalAddress -like '*:*') { 'IPv6' } else { 'IPv4' }
        [PSCustomObject]@{port=$_.LocalPort; family=$family}
    }
ConvertTo-Json -Compress -InputObject @($rows)
"""


def socket_families(browser, ports):
    session = browser.new_browser_cdp_session()
    try:
        processes = session.send("SystemInfo.getProcessInfo")["processInfo"]
    finally:
        session.detach()
    query = {"pids": [p["id"] for p in processes if p["id"] > 0], "ports": ports}
    result = subprocess.run(
        ["pwsh", "-NoProfile", "-NonInteractive", "-Command", SOCKETS],
        input=json.dumps(query), capture_output=True, text=True, check=True, timeout=12,
    )
    rows = json.loads(result.stdout)
    if sorted(r["port"] for r in rows) != sorted(set(ports)) or len(set(ports)) != len(ports):
        raise SystemExit("Cannot uniquely attribute each candidate port to this test browser.")
    return {r["port"]: r["family"] for r in rows}


def udp_sent():
    # MIB_UDPSTATS.dwOutDatagrams; counters are system-wide, not per-process.
    result = {}
    for family, af in (("IPv4", socket.AF_INET), ("IPv6", socket.AF_INET6)):
        stats = (ctypes.c_uint32 * 5)()
        if ctypes.windll.iphlpapi.GetUdpStatisticsEx(ctypes.byref(stats), af):
            raise SystemExit("Unable to read Windows UDP counters.")
        result[family] = stats[3]
    return result


def transfer(sender, receiver, sizes, family):
    # AF_INET is IPv4 only; an IPv6 wildcard socket may also carry IPv4.
    # On an unchanged IPv6 ICE path require at least one batch per direction
    # too large to fit in ALL transmitted IPv4 datagrams during that batch.
    # Other processes can inflate the OS counters, so sample in short windows.
    confirmed = False
    for first in range(0, len(sizes), 32):
        batch = sizes[first:first + 32]
        start = udp_sent()
        sender.evaluate("send", [first, batch])
        verify(receiver, sizes[:first + len(batch)])
        delta = {k: (n - start[k]) % (2**32) for k, n in udp_sent().items()}
        if delta[family] * 65535 >= sum(batch) and (family == "IPv4" or delta["IPv4"] * 65535 < sum(batch)):
            confirmed = True
    if not confirmed:
        raise SystemExit("UDP counters inconclusive; check background traffic, then retry.")


def selected(page):
    return page.evaluate("""async () => {
        const stats = await peer.getStats()
        const t = [...stats.values()].find(s => s.type === 'transport' && s.selectedCandidatePairId)
        const pair = stats.get(t.selectedCandidatePairId)
        const c = [pair.localCandidateId, pair.remoteCandidateId].map(id => stats.get(id))
        if (!pair.nominated || pair.state !== 'succeeded' || !Number.isInteger(t.selectedCandidatePairChanges)
            || !c.every(v => v.candidateType === 'host' && v.protocol === 'udp')) throw Error('ICE path')
        return {path: [pair.id, t.selectedCandidatePairChanges], ports: c.map(v => v.port),
                tx: pair.bytesSent, rx: pair.bytesReceived}
    }""")


def run(browsers, scripts, requested):
    errors, observed = [], {}
    a, b = [endpoint(browser, side, scripts, errors)
            for browser, side in zip(browsers, ("left", "right"))]

    def select(page, code):
        candidates = page.evaluate("""async code => {
            const {unpack, family} = await import('/signal.ts')
            return unpack(code, peer.localDescription.type).hosts.map(([addr, port]) => [port, family(addr)])
        }""", code)
        families = socket_families(page.context.browser, [port for port, _ in candidates])
        observed[page] = {port: (families[port], kind) for port, kind in candidates}
        if requested == "default":
            return code
        ports = [port for port, family in families.items() if family == requested]
        if not ports:
            raise SystemExit("No usable " + requested + " candidate from Chrome on this host.")
        # Pass a subset of the browser's own candidates, never synthesize a
        # candidate, modify its priority, or replace an mDNS name with an IP.
        return page.evaluate("""async ([code, ports]) => {
            const {pack, unpack} = await import('/signal.ts')
            const s = unpack(code, peer.localDescription.type)
            return pack({...s, hosts: s.hosts.filter(([,port]) => ports.includes(port))})
        }""", [code, ports])

    pair(a, b, select)
    for page in (a, b):
        page.evaluate("subscribe()")
    first = [selected(a), selected(b)]
    left, right = first[0]["ports"]
    family, kind = observed[a][left]
    other, remote_kind = observed[b][right]
    assert family == other and first[1]["ports"] == [right, left]
    assert requested in ("default", family)
    forward, back = [1, 16383] + [16384] * 255, [16383] * 128 + [128]
    transfer(a, b, forward, family)
    transfer(b, a, back, family)
    for before, page, tx, rx in zip(first, (a, b), (forward, back), (back, forward)):
        after = selected(page)
        assert before["path"] == after["path"] and before["ports"] == after["ports"]
        assert after["tx"] - before["tx"] >= sum(tx) and after["rx"] - before["rx"] >= sum(rx)
    a.evaluate("wire.close()")
    for page in (a, b):
        page.wait_for_function("ends===1 && peer.connectionState==='closed'")
        page.close()
    assert not errors
    print(f"PASS {requested}: {kind}/{remote_kind} -> {family} host/udp, "
          f"stable ICE path + UDP counters, verified {sum(forward)} / {sum(back)} bytes", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--only", choices=["default", "IPv4", "IPv6"])
    args = parser.parse_args()
    if sys.platform != "win32" or not __debug__:
        raise SystemExit("Use a Windows Python interpreter with assertions enabled.")
    lab = Path(__file__).resolve().parents[2] / ".work" / "wifi-lab"
    lab.mkdir(parents=True, exist_ok=True)
    os.environ["TMP"] = os.environ["TEMP"] = str(lab)
    try:
        scripts = sources()
        with sync_playwright() as pw:
            with closing(pw.chromium.launch(channel="chrome")) as left, closing(
                pw.chromium.launch(channel="chrome")
            ) as right:
                for mode in ([args.only] if args.only else ["default", "IPv6", "IPv4"]):
                    run([left, right], scripts, mode)
    except Exception as error:
        # Do not print Playwright arguments, raw ICE messages or browser logs.
        raise SystemExit(f"Path verification failed: {type(error).__name__}") from None
