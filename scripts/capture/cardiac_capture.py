"""Record real stage events from the cardiac agent pipeline (LLM off) for the portfolio demo."""
import json, sys
from pathlib import Path
proj = Path(sys.argv[1]); out = Path(sys.argv[2])
sys.path[:0] = [str(proj / 'src'), str(proj)]
from agentic import orchestrator
from frontend.app import App
deps = orchestrator.default_deps(need_ecg=True, need_chart=False, source='demo')
print('unavailable:', deps.unavailable)
app = App(deps, llm=None)
cases = {}
for rec, start in [('100', 0), ('233', 60), ('213', 300), ('232', 30)]:
    q = {'record': [rec], 'start': [str(start)], 'seconds': ['20'], 'peaks': ['annotation']}
    events = []
    for kind, data in app.run(q):
        if kind == 'error': print(rec, 'ERROR', data); break
        events.append({'kind': kind, 'data': data})
    cases[rec] = events
    print(rec, [ (e['data'].get('stage'), len(json.dumps(e['data']))) for e in events])
out.write_text(json.dumps(cases))
print('wrote', out, out.stat().st_size)
