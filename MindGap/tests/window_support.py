"""Small helpers for packaged clients with a restrictive content policy."""
from time import monotonic

from pwa_upgrade import snap


def await_check(p, assertion):
    timeout = monotonic() + 8
    while monotonic() < timeout:
        if p.evaluate(assertion):
            return
        p.wait_for_timeout(60)
    raise AssertionError(assertion)


def check(page, args, name):
    page.evaluate("document.fonts.ready")
    assert page.evaluate("document.body.scrollWidth <= innerWidth + 1"), name
    snap(page, args.output, name)
    if args.axe:
        page.evaluate(args.axe.read_text("utf8") + "\n;void 0;")
        issues = page.evaluate("""async () => (await axe.run(document,{
           runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']},
           resultTypes:['violations']
        })).violations.map(x=>[x.id,x.impact,x.nodes.slice(0,3).map(n=>n.target)])""")
        assert not issues, (name, issues)
