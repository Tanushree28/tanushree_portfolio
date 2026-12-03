"""Count real encoder tokens; find where the 128-token limit cuts each raw profile."""
import json, sys
from transformers import AutoTokenizer
src, out = sys.argv[1], sys.argv[2]
tok = AutoTokenizer.from_pretrained(sys.argv[3])
d = json.load(open(src))
LIMIT = 128
res = []
for r in d['users']:
    enc = tok(r['raw'], add_special_tokens=True, return_offsets_mapping=True)
    n = len(enc['input_ids'])
    # last content token kept within the limit (CLS + 126 content + SEP)
    offs = [o for o in enc['offset_mapping'] if o[1] > 0]
    cut = offs[LIMIT - 3][1] if n > LIMIT else len(r['raw'])
    s_n = len(tok(r['summary'])['input_ids'])
    res.append({**r, 'raw_tokens': n, 'cut_char': cut, 'summary_tokens': s_n})
d['users'] = res; d['config']['encoder'] = 'paraphrase-multilingual-MiniLM-L12-v2'; d['config']['max_seq_length'] = LIMIT
json.dump(d, open(out, 'w'), ensure_ascii=False)
import statistics
print('users', len(res), 'median raw tokens', statistics.median(r['raw_tokens'] for r in res),
      'share over limit', sum(r['raw_tokens'] > LIMIT for r in res) / len(res),
      'max summary tokens', max(r['summary_tokens'] for r in res))
for r in res[:3]: print(r['user'], r['raw_tokens'], r['cut_char'], len(r['raw']), r['summary_tokens'])
