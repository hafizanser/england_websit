import json, sys, yaml, glob, os
from openapi_spec_validator import validate
from openapi_schema_validator import OAS30Validator
spec = json.load(open('out/openapi.json')); validate(spec); print('openapi.json valid OAS', spec['openapi'])
y = yaml.safe_load(open('out/openapi.yaml')); validate(y); print('openapi.yaml valid; identical to json:', y == spec)
def resolve(s):
    while isinstance(s, dict) and '$ref' in s:
        s = spec['components']['schemas'][s['$ref'].split('/')[-1]]
    return s
def props(s):
    s = resolve(s); out = {}
    for part in s.get('allOf', []): out.update(props(part))
    out.update(s.get('properties', {})); return out
undoc = []
def cover(v, s, where):
    s = resolve(s)
    if s.get('additionalProperties') not in (None, False) and not s.get('properties'): return
    if isinstance(v, dict):
        p = props(s)
        if not p:
            if s.get('additionalProperties'): 
                for k,x in v.items(): cover(x, s['additionalProperties'] if isinstance(s['additionalProperties'], dict) else {}, f'{where}.{k}')
            return
        for k, x in v.items():
            if k not in p: undoc.append(f'{where}.{k}')
            else: cover(x, p[k], f'{where}.{k}')
    elif isinstance(v, list) and 'items' in s:
        for i, x in enumerate(v[:3]): cover(x, s['items'], f'{where}[]')
errs = 0; n = 0
for p, ops in spec['paths'].items():
    for m, o in ops.items():
        for st, r in o['responses'].items():
            c = r.get('content', {}).get('application/json')
            if not c: continue
            for name, ex in c.get('examples', {}).items():
                n += 1
                sch = {'components': spec['components'], **c['schema']}
                v = OAS30Validator(sch)
                e = list(v.iter_errors(ex['value']))
                if e: errs += 1; print('SCHEMA FAIL', m, p, st, name, e[0].message[:200], list(e[0].path))
                cover(ex['value'], c['schema'], f'{m.upper()} {p} {st}')
print(f'examples validated: {n}, failures: {errs}')
print('undocumented fields:', len(set(undoc))); [print('  ', u) for u in sorted(set(undoc))]
