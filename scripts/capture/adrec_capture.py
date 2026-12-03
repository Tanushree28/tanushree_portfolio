"""Rebuild raw user profiles (the project's own code) for a few users and pair with their saved Mistral summaries."""
import json, sys
from pathlib import Path
root = Path(sys.argv[1]); out = Path(sys.argv[2])
sys.path.insert(0, str(root / 'LLM-rec' / 'src'))
import pandas as pd
import build_generative_user_profiles as g
from generation_utils import load_generation_config
cfg = load_generation_config(str(g.DEFAULT_CONFIG))
item_cfg, user_cfg = cfg['item_profile'], cfg['user_profile']
summ = json.load(open(root / 'kuairec' / 'embeddings' / 'user_generative_summaries.json'))['summaries']
want = [int(u) for u in list(summ.keys())[:400]]
bm = pd.read_csv(root / 'kuairec/data/big_matrix.csv', dtype={'user_id':'int32','video_id':'int32'},
                 usecols=['user_id','video_id','watch_ratio'])
bm = bm[bm.user_id.isin(want)]
id2text = g._load_metadata(root / 'kuairec' / 'data', item_cfg)
uids, texts = g._build_raw_profiles(bm, id2text, top_k=user_cfg['top_k'], item_separator=user_cfg['item_separator'],
                                    deduplicate=user_cfg['deduplicate_descriptions'], fallback_text=item_cfg['fallback_text'])
rows = [{'user': u, 'raw': t, 'summary': summ[str(u)], 'n_interactions': int((bm.user_id == u).sum())} for u, t in zip(uids, texts)]
print('top_k', user_cfg['top_k'], 'fields', item_cfg['fields'])
out.write_text(json.dumps({'config': {'top_k': user_cfg['top_k'], 'fields': item_cfg['fields'],
    'prompt': cfg['generative']['prompt_template']}, 'users': rows}, ensure_ascii=False))
for r in rows[:4]: print(r['user'], len(r['raw']), r['raw'][:300], '\n  ->', r['summary'])
