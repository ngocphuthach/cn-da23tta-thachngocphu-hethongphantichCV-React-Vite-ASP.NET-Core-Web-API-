"""Offline evaluation of a labeled synthetic corpus and optional recorded predictions.

This script never calls an external AI provider or reads production CVs.
"""
from argparse import ArgumentParser
from pathlib import Path
import json
import re


def keyword_predictions(case):
    """Deliberately simple exact-term baseline; does not reason about negation."""
    text = case['cv'].casefold()
    return sorted(code for code, terms in case['candidateTerms'].items()
                  if any(re.search(r'(?<![\w+#])' + re.escape(term.casefold()) + r'(?![\w+#])', text) for term in terms))


def metrics(cases, predictions):
    tp = fp = fn = exact = 0
    per_case = []
    for case in cases:
        expected = set(case['expectedVerifiedSkills'])
        predicted = set(predictions[case['id']])
        t, f, n = len(expected & predicted), len(predicted - expected), len(expected - predicted)
        tp += t; fp += f; fn += n; exact += expected == predicted
        per_case.append({'id': case['id'], 'falsePositive': sorted(predicted - expected), 'falseNegative': sorted(expected - predicted)})
    precision = tp / (tp + fp) if tp+fp else None
    recall = tp / (tp + fn) if tp+fn else None
    f1 = 2*tp/(2*tp+fp+fn) if 2*tp+fp+fn else None
    return {'cases': len(cases), 'tp':tp,'fp':fp,'fn':fn,'microPrecision':precision,'microRecall':recall,'microF1':f1,
            'exactMatch': exact/len(cases) if cases else None,'errors':[r for r in per_case if r['falsePositive'] or r['falseNegative']]}


def main():
    parser=ArgumentParser(description=__doc__)
    parser.add_argument('--cases',type=Path,default=Path(__file__).resolve().parents[2]/'docs/evaluation/evaluation-cases.json')
    parser.add_argument('--predictions',type=Path,help='JSON mapping case IDs to verified skill-code arrays from recorded LLM or hybrid runs')
    parser.add_argument('--method',default='hybrid',choices=['llm','hybrid'])
    parser.add_argument('--output',type=Path)
    args=parser.parse_args()
    cases=json.loads(args.cases.read_text(encoding='utf-8'))['cases']
    ids=[c['id'] for c in cases]
    if len(ids)!=len(set(ids)): raise ValueError('Duplicate case IDs')
    report={'dataset':'synthetic-v1; not representative of real applicants', 'keywordBaseline':metrics(cases,{c['id']:keyword_predictions(c) for c in cases}), 'llm':'Not Tested','hybrid':'Not Tested'}
    if args.predictions:
        values=json.loads(args.predictions.read_text(encoding='utf-8'))
        if set(values)!=set(ids) or any(not isinstance(v,list) or any(not isinstance(x,str) for x in v) for v in values.values()):
            raise ValueError('Predictions must include exactly every case ID and a list of skill codes for each case.')
        report[args.method]=metrics(cases,values)
    content=json.dumps(report,ensure_ascii=False,indent=2)+'\n'
    if args.output: args.output.write_text(content,encoding='utf-8')
    print(content,end='')

if __name__=='__main__':main()
