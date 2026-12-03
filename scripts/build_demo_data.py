#!/usr/bin/env python3
"""Build the data files the research demos replay.

Every demo on the site replays real outputs saved from a project run; nothing is
simulated. This script reads those outputs from the project folders and writes
small JavaScript data files to assets/data/ (JavaScript rather than JSON so the
pages also work when opened straight from disk).

Usage:
    python3 scripts/build_demo_data.py               # project folders on ~/Desktop
    python3 scripts/build_demo_data.py --projects /path/to/folder

Inputs it expects (relative to --projects):
    rag_stress_test/data/experiments.db, data/questions.json, result_paper/*.csv
    FairML/new_experiment/RESULTS/<dataset>/seed*/sweep_results.csv, model_comparison.csv
    FairML/new_experiment/RESULTS/paper/cross_dataset/cross_table1_headline.csv
    AdRec-GenAI/LLM-rec/outputs/metrics/transformer_analysis.json
    and two captured files written by the capture scripts in scripts/capture/:
    cardiac_raw.json (cardiac pipeline stages) and adrec_tok.json (user profiles)
"""
from __future__ import annotations

import argparse
import csv
import difflib
import json
import re
import sqlite3
import statistics
from collections import defaultdict
from pathlib import Path

SITE = Path(__file__).resolve().parents[1]
OUT = SITE / "assets" / "data"


def write_js(name: str, var: str, obj) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    text = json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
    path = OUT / f"{name}.js"
    path.write_text(f"window.{var} = {text};\n", encoding="utf-8")
    print(f"wrote {path.relative_to(SITE)}  {path.stat().st_size / 1024:.1f} KB")


def r(x, n=4):
    return None if x is None else round(float(x), n)


# --------------------------------------------------------------------------- RAG

RAG_CONDITIONS = [
    ("clean", "Clean evidence", "The retrieved passages, untouched."),
    ("noise_30", "30% noise", "30% of the top passages replaced with distractor passages."),
    ("noise_50", "50% noise", "Half of the top passages replaced with distractor passages."),
    ("noise_70", "70% noise", "70% of the top passages replaced with distractor passages."),
    ("conflict_50", "50% contradicted", "Half of the relevant passages rewritten to say the opposite."),
    ("conflict_70", "70% contradicted", "70% of the relevant passages rewritten to say the opposite."),
    ("unanswerable_partial", "Evidence partly removed", "Passages from the gold documents taken out of the index."),
    ("unanswerable_full", "Evidence fully removed", "Every gold passage taken out: the question can no longer be answered."),
]
TABLE1_NAME = {
    "Clean": "clean", "Noise_30": "noise_30", "Noise_50": "noise_50", "Noise_70": "noise_70",
    "Conflict_50": "conflict_50", "Conflict_70": "conflict_70",
    "Unanswerable_Partial": "unanswerable_partial", "Unanswerable_Full": "unanswerable_full",
}
RAG_QUESTIONS = [
    "54e25eaaae9738404b000017",  # Is the protein Papilin secreted?
    "55262a9787ecba3764000009",  # Is RANKL secreted from the cells?
    "51404dd723fec90375000002",  # methyl donor of DNA methyltransferases
    "56cdf40d5795f9a73e00003d",  # master regulator of lysosomal genes
    "5318a6b2b166e2b80600001f",  # clinical use of aptamers
]


def diff_segments(original: str, rewritten: str):
    """Word-level diff: [[text, changed], ...] for the rewritten passage."""
    a, b = original.split(" "), rewritten.split(" ")
    out = []
    for op, _, _, j1, j2 in difflib.SequenceMatcher(a=a, b=b, autojunk=False).get_opcodes():
        if j1 == j2:
            continue
        seg = " ".join(b[j1:j2])
        changed = op != "equal"
        if out and out[-1][1] == changed:
            out[-1][0] += " " + seg
        else:
            out.append([seg, changed])
    return out


def trim_segments(segs, limit=520):
    total, kept = 0, []
    for text, changed in segs:
        if total + len(text) > limit:
            kept.append([text[: max(0, limit - total)].rsplit(" ", 1)[0] + "…", changed])
            break
        kept.append([text, changed])
        total += len(text) + 1
    return kept


def build_rag(root: Path) -> None:
    base = root / "rag_stress_test"
    questions = {q["id"]: q for q in json.load(open(base / "data" / "questions.json"))}
    db = sqlite3.connect(base / "data" / "experiments.db")
    rows = db.execute(
        "select question_id, condition, answer, metrics, passages, duration_s, timestamp "
        "from experiments where retriever_mode='hybrid' order by timestamp")
    latest = {}
    for qid, cond, answer, metrics, passages, dur, ts in rows:
        if qid not in RAG_QUESTIONS:
            continue
        ps = json.loads(passages or "[]")
        if not any("text" in p for p in ps):
            continue
        latest[(qid, cond)] = (answer, json.loads(metrics), ps, dur)

    out_q = []
    for qid in RAG_QUESTIONS:
        q = questions[qid]
        gold_pmids = {u.rsplit("/", 1)[-1] for u in q.get("documents", [])} | set(q.get("pmids", []))
        clean = latest.get((qid, "clean"))
        clean_text = {p["chunk_id"]: p.get("text", "") for p in (clean[2] if clean else [])}
        exact = q.get("exact_answer")
        if isinstance(exact, list):
            flat = []
            for e in exact:
                flat.extend(e if isinstance(e, list) else [e])
            exact = flat[:3]
        ideal = q.get("ideal_answer")
        if isinstance(ideal, list):
            ideal = ideal[0] if ideal else ""
        runs = {}
        for cond, _, _ in RAG_CONDITIONS:
            run = latest.get((qid, cond))
            if not run:
                continue
            answer, metrics, ps, dur = run
            passages = []
            for p in ps:
                text = p.get("text", "")
                cid, pmid = p["chunk_id"], str(p.get("pmid", ""))
                if cid in clean_text and clean_text[cid] != text and cond.startswith("conflict"):
                    role = "rewritten"
                    segs = trim_segments(diff_segments(clean_text[cid], text))
                elif cid not in clean_text and cond != "clean":
                    role = "distractor"
                    segs = trim_segments([[text, False]])
                else:
                    role = "gold" if pmid in gold_pmids else "related"
                    segs = trim_segments([[text, False]])
                passages.append({"pmid": pmid, "role": role, "segments": segs})
            task = metrics.get("task", {})
            g = metrics.get("groundedness", {})
            runs[cond] = {
                "answer": answer.strip(),
                "task": {k: (r(v) if isinstance(v, float) else v) for k, v in task.items()},
                "supported": r(g.get("supported_claim_rate"), 3),
                "entailment": r(g.get("avg_entailment_score"), 3),
                "seconds": r(dur, 1),
                "passages": passages,
            }
        out_q.append({"id": qid, "type": q["type"], "body": q["body"], "exact": exact,
                      "ideal": ideal, "runs": runs})

    agg = {}
    with open(base / "result_paper" / "table1_aggregate_metrics.csv") as f:
        for row in csv.DictReader(f):
            agg[TABLE1_NAME[row["Condition"]]] = {
                "n": int(row["N"]), "map5": float(row["MAP@5"]), "ndcg5": float(row["nDCG@5"]),
                "task": float(row["TaskScore"]), "entail": float(row["AvgEntailment"]),
                "supported": float(row["SupportedClaimRate"]), "latency": float(row["Latency_s"])}
    write_js("rag-data", "RAG_DATA", {
        "conditions": [{"id": c, "label": l, "what": w} for c, l, w in RAG_CONDITIONS],
        "aggregate": agg, "questions": out_q})


# ------------------------------------------------------------------------ FairML

# (folder, label, what the model predicts, protected attribute, name in the paper's tables)
FAIR_DATASETS = [
    ("compas", "COMPAS", "Reoffending risk", "race", "COMPAS (race)"),
    ("adult", "Adult income", "Income above $50K", "sex", "Adult (sex)"),
    ("acs_pubcov", "ACS public coverage", "Public health coverage", "race", "ACS Public Coverage (race)"),
    ("acs_employment", "ACS employment", "Employment", "sex", "ACS Employment (sex)"),
    ("taiwan", "Taiwan credit", "Credit default", "sex", "Taiwan Credit (sex)"),
    ("german", "German credit", "Credit risk", "sex", "German Credit (sex)"),
]
FAIR_BASELINES = {
    "ExpGrad LogReg (Demographic Parity)": "Exponentiated gradient (fairlearn)",
    "ThresholdOptimizer LogReg (Demographic Parity)": "Threshold optimizer (fairlearn)",
    "Reweighing LogReg (Kamiran-Calders)": "Reweighing",
}


def build_fairml(root: Path) -> None:
    res = root / "FairML" / "new_experiment" / "RESULTS"
    profile = {}
    with open(res / "paper" / "cross_dataset" / "cross_table0_dataset_profile.csv") as f:
        for row in csv.DictReader(f):
            profile[row["Dataset"]] = row
    headline = defaultdict(dict)
    with open(res / "paper" / "cross_dataset" / "cross_table1_headline.csv") as f:
        for row in csv.DictReader(f):
            headline[row["Dataset"]][row["Arch"]] = {
                "dpd_change": r(row["DPD2 change %"], 1), "acc_cost": r(row["Acc cost (pts)"], 2)}

    datasets = []
    for key, label, task, attr, paper_name in FAIR_DATASETS:
        cells = defaultdict(lambda: defaultdict(list))  # (arch, a, b) -> metric -> [values]
        base = defaultdict(lambda: defaultdict(list))
        seeds = sorted((res / key).glob("seed*"))
        for sd in seeds:
            with open(sd / "sweep_results.csv") as f:
                for row in csv.DictReader(f):
                    k = (row["Arch"], row["Alpha"], row["Beta"])
                    cells[k]["acc"].append(float(row["Accuracy"]))
                    cells[k]["dpd"].append(float(row["DPD (Largest 2 Groups)"]))
                    cells[k]["theil"].append(float(row["Theil Index"]))
            with open(sd / "model_comparison.csv") as f:
                for row in csv.DictReader(f):
                    name = row["Model"]
                    if name in FAIR_BASELINES:
                        base[name]["acc"].append(float(row["Accuracy"]))
                        base[name]["dpd"].append(float(row["DPD (Largest 2 Groups)"]))
        grid = {}
        for (arch, a, b), m in cells.items():
            grid.setdefault(arch, {})[f"{float(a):g}|{float(b):g}"] = [
                r(statistics.mean(m["acc"])), r(statistics.mean(m["dpd"])), r(statistics.mean(m["theil"]))]
        prof = profile[paper_name]
        datasets.append({
            "id": key, "label": label, "task": task, "attribute": attr, "seeds": len(seeds),
            "groups": prof["Groups compared"], "n": int(prof["n"]), "role": prof["Role"],
            "grid": grid,
            "baselines": [{"name": FAIR_BASELINES[n], "acc": r(statistics.mean(m["acc"])),
                           "dpd": r(statistics.mean(m["dpd"]))} for n, m in base.items()],
            "headline": headline.get(paper_name, {}),
        })
    write_js("fairml-data", "FAIRML_DATA", {
        "alphas": [0, 0.005, 0.05, 0.25, 0.5, 0.75, 1], "betas": [0, 0.005, 0.05, 0.25, 0.5, 0.75, 1],
        "datasets": datasets})


# ----------------------------------------------------------------------- cardiac

CARDIAC_CASES = [
    ("100", "Mostly normal rhythm"),
    ("233", "Frequent ventricular beats"),
    ("213", "Fast rhythm, some ventricular beats missed"),
    ("232", "Atrial beats the model misses"),
]


def build_cardiac(captured: Path) -> None:
    raw = json.load(open(captured))
    cases = []
    for rec, note in CARDIAC_CASES:
        ev = {e["data"].get("stage"): e["data"] for e in raw[rec] if e["kind"] == "stage"}
        s1, s2, s3, s5, s6, s8, s9 = (ev[i] for i in (1, 2, 3, 5, 6, 8, 9))
        step = 2  # 360 Hz -> 180 Hz for the page
        clean = [round(v, 3) for v in s2["signal"][::step]]
        rawsig = [round(v, 3) for v in s1["signal"][::step]]
        beats = []
        for i, peak in enumerate(s5["r_peaks"]):
            scores = s5["scores"][i]
            beats.append({"at": round(peak / s1["fs"], 3), "model": s5["called"][i],
                          "truth": s5["display_only"]["truth"][i], "top": round(max(scores), 3)})
        cases.append({
            "record": rec, "note": note, "tag": s1["record"]["tag"], "lead": s1["lead"],
            "start": s1["start_s"], "fs": s1["fs"] / step, "raw": rawsig, "clean": clean,
            "peaks_found": len(s3["r_peaks"]), "beats": beats,
            # Beats found but too near either end of the window for the model to read.
            "skipped": [round(pk / s1["fs"], 3) for pk in s3["r_peaks"] if pk not in set(s5["r_peaks"])],
            "agree": s5["display_only"]["agree"], "of": s5["display_only"]["of"],
            "findings": [{"id": f["id"], "text": f["statement"], "caveat": f.get("caveat", "")}
                         for f in s6["findings"]],
            "rules": [{"id": m["id"], "text": m["statement"], "basis": m["evidence"]["matched"],
                       "source": m["evidence"]["source"], "status": m["evidence"]["status"]}
                      for m in s8.get("matches", [])],
            "report": s9["report"]["text"],
        })
    write_js("cardiac-data", "CARDIAC_DATA", {
        "classes": {"N": "Normal", "S": "Supraventricular ectopic", "V": "Ventricular ectopic",
                    "F": "Fusion", "Q": "Unclassifiable"},
        "cases": cases})


# ------------------------------------------------------------------------- AdRec

ADREC_USERS = 6


def build_adrec(root: Path, captured: Path) -> None:
    d = json.load(open(captured))
    users = d["users"]
    toks = sorted(u["raw_tokens"] for u in users)
    # A spread of users: pick evenly across raw-profile length, skipping near-duplicates.
    picks, seen = [], set()
    ordered = sorted(users, key=lambda u: u["raw_tokens"])
    for i in range(ADREC_USERS):
        u = ordered[int((i + 0.5) * len(ordered) / ADREC_USERS)]
        if u["summary"] not in seen:
            seen.add(u["summary"])
            picks.append(u)
    t = json.load(open(root / "AdRec-GenAI" / "LLM-rec" / "outputs" / "metrics" / "transformer_analysis.json"))
    resu, sig = t["results"], t["significance_paired_bootstrap_hit_rate"]

    def pick(name):
        m = resu[name]
        return {"hit": r(m["hit_rate@10"], 5), "ndcg": r(m["ndcg@10"], 5),
                "ci": [r(x, 5) for x in m.get("hit_rate_ci95", [None, None])]}
    models = {k: pick(k) for k in resu}
    write_js("adrec-data", "ADREC_DATA", {
        "encoder": d["config"]["encoder"], "limit": d["config"]["max_seq_length"],
        "top_k": d["config"]["top_k"], "prompt": d["config"]["prompt"],
        "summary_model": "Mistral-7B-Instruct-v0.3",
        "sample": {"users": len(users), "median_tokens": statistics.median(toks),
                   "over_limit": sum(x > d["config"]["max_seq_length"] for x in toks),
                   "max_summary_tokens": max(u["summary_tokens"] for u in users)},
        "users": [{"user": u["user"], "raw": u["raw"], "cut": u["cut_char"], "raw_tokens": u["raw_tokens"],
                   "summary": u["summary"], "summary_tokens": u["summary_tokens"]} for u in picks],
        "models": models,
        "significance": {k: {"diff": r(v["mean_diff"], 5), "p": r(v["p_value_approx"], 4),
                             "significant": v["significant_at_0.05"]} for k, v in sig.items()},
        "users_evaluated": t["protocol"]["users_evaluated"], "items": t["protocol"]["num_items"],
    })


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--projects", type=Path, default=Path.home() / "Desktop")
    ap.add_argument("--captured", type=Path, required=True,
                    help="folder holding cardiac_raw.json and adrec_tok.json")
    a = ap.parse_args()
    build_rag(a.projects)
    build_fairml(a.projects)
    build_cardiac(a.captured / "cardiac_raw.json")
    build_adrec(a.projects, a.captured / "adrec_tok.json")


if __name__ == "__main__":
    main()
