#!/usr/bin/env python3
"""Collect iRacing's public car, track and user-manual listings.

  python3 collect.py lists   cars.json, tracks.json and manuals.json from the three listing pages
  python3 collect.py aids    reads every user manual (PDF) and records what it says about traction control and ABS
  python3 collect.py layouts every current track layout, from Sim Racer Hub's configuration table
  python3 collect.py build   catalog/cars.json and catalog/tracks.json from all of the above and catalog/club-series.json
  python3 collect.py images  the thumbnails of the catalog's cars and tracks, into static/catalog

Needs python3 and poppler's pdftotext. Writes to ./out. The pages are iRacing's; this only reads them.
"""
import html, json, os, re, subprocess, sys, urllib.request
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')
PDF = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'pdf')
SITE = 'https://www.iracing.com'
def get(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (catalog collector for analogracingclub.com)'})
    return urllib.request.urlopen(req, timeout=120).read()
text = lambda s: re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', s))).strip()
def sectioned(page, item_re):
    """Every item match, with the text of the <h2> before it."""
    heads = [(m.start(), text(m.group(1))) for m in re.finditer(r'<h2[^>]*>(.*?)</h2>', page, re.S)]
    for m in re.finditer(item_re, page, re.S):
        before = [h for pos, h in heads if pos < m.start()]
        yield (before[-1] if before else None), m
def grid(kind):
    page = get(f'{SITE}/{kind}/').decode('utf8')
    item = r'<div class="grid-item-img-container">\s*<a href="' + SITE + '/' + kind + r'/([^"/]+)/?">\s*<img[^>]*?src="([^"]+)"(.*?)<h6[^>]*>(.*?)</h6>'
    rows, seen = [], set()
    for section, m in sectioned(page, item):
        slug = m.group(1)
        if slug in seen: continue
        seen.add(slug)
        name = re.sub(r'\s*learn more\s*$', '', text(m.group(4)), flags=re.I)
        rows.append({'slug': slug, 'name': name, 'section': section, 'image': m.group(2), 'page': f'{SITE}/{kind}/{slug}/'})
    return rows
def manuals():
    page = get(f'{SITE}/resources/user-manuals/').decode('utf8')
    item = r'<a href="([^"]+\.pdf)"[^>]*>\s*<img[^>]*?src="([^"]+)"[^>]*>\s*</a>\s*(?:<figcaption[^>]*>(.*?)</figcaption>)?'
    rows, seen = [], set()
    for section, m in sectioned(page, item):
        if m.group(1) in seen: continue
        seen.add(m.group(1))
        rows.append({'title': text(m.group(3) or ''), 'section': section, 'manual': m.group(1), 'cover': m.group(2)})
    return rows
def save(name, data):
    os.makedirs(OUT, exist_ok=True)
    json.dump(data, open(os.path.join(OUT, name), 'w'), indent=1, ensure_ascii=False)
def lists():
    cars, tracks, man = grid('cars'), grid('tracks'), manuals()
    save('cars.json', cars); save('tracks.json', tracks); save('manuals.json', man)
    count = lambda rows: ', '.join(f'{k} {v}' for k, v in sorted({r['section']: sum(1 for x in rows if x['section'] == r['section']) for r in rows}.items(), key=lambda kv: str(kv[0])))
    print(f'cars {len(cars)}: {count(cars)}'); print(f'tracks {len(tracks)}: {count(tracks)}'); print(f'manuals {len(man)}: {count(man)}')
    print('untitled manuals:', sum(1 for m in man if not m['title']), '| e.g.', man[0])
TC = re.compile(r'traction\s+control|\bTC\s?(?:1|2|setting|slip|gain|level|map|switch|toggle)\b|\bTCR?\s+(?:setting|level)', re.I)
ABS = re.compile(r'\bABS\b|anti-?lock', re.I)
NEG = re.compile(r'(?:\bno\b|\bnot\b|without|does not|doesn.t|lacks?|absence of|not equipped)[^.]{0,60}(?:traction control|\bABS\b|anti-?lock|driver aids?)', re.I)
def aids(only=None):
    man = json.load(open(os.path.join(OUT, 'manuals.json')))
    done = {}
    path = os.path.join(OUT, 'aids.json')
    if os.path.exists(path): done = json.load(open(path))
    os.makedirs(PDF, exist_ok=True)
    for m in man:
        url = m['manual']
        if url in done or (only and not any(o in url for o in only)): continue
        f = os.path.join(PDF, os.path.basename(url))
        try:
            if not os.path.exists(f): open(f, 'wb').write(get(url))
            body = subprocess.run(['pdftotext', '-layout', f, '-'], capture_output=True, text=True, timeout=120).stdout
        except Exception as e:
            done[url] = {'title': m['title'], 'error': str(e)}; continue
        flat = re.sub(r'\s+', ' ', body)
        snip = lambda rx: [flat[max(0, x.start() - 70):x.end() + 70] for x in list(rx.finditer(flat))[:3]]
        done[url] = {'title': m['title'], 'pages': body.count('\f'), 'chars': len(flat), 'tc': len(TC.findall(flat)), 'abs': len(ABS.findall(flat)), 'tcSnippets': snip(TC), 'absSnippets': snip(ABS), 'negative': snip(NEG), 'opening': flat[:400]}
        json.dump(done, open(path, 'w'), indent=1, ensure_ascii=False)
        os.remove(f)
    print('manuals read:', len(done), 'of', len(man))
SRH = 'https://www.simracerhub.com/scoring/configs.php'
slug = lambda s: re.sub(r'^-+|-+$', '', re.sub(r'[^a-z0-9]+', '-', html.unescape(s).lower()))
RETIRED = re.compile(r'\[(?:Retired|Ret)\]', re.I)
def layouts():
    """One row per layout, as Sim Racer Hub lists them (the table the old site's track catalog was imported from)."""
    page = get(SRH).decode('utf8', 'replace')
    rows = []
    for m in re.finditer(r"<tr class='jsTableRow' id='cfg_(\d+)'>(.*?)</tr>", page, re.S):
        cells = [text(c) for c in re.findall(r'<td[^>]*>(.*?)</td>', m.group(2), re.S)]
        if len(cells) < 8: continue
        track, config, short, free, length, turns, kind, night = cells[:8]
        if any(RETIRED.search(x or '') for x in (track, config, short)): continue
        rows.append({'srhConfigId': int(m.group(1)), 'track': track, 'config': config or None, 'shortName': short, 'type': kind,
                     'lengthMi': float(length) if length else None, 'turns': int(turns) if turns else None, 'free': free == 'Yes', 'night': night == 'Yes'})
    save('layouts.json', rows); print('layouts', len(rows), 'on', len({r['track'] for r in rows}), 'tracks')
ROOT = os.environ.get('ARC_REPO') or os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
def build():
    load = lambda n: json.load(open(os.path.join(OUT, n)))
    cars, man, aid, tracks, lay = load('cars.json'), load('manuals.json'), load('aids.json'), load('tracks.json'), load('layouts.json')
    bycar = {c['slug']: c for c in cars}; bytitle = {m['title']: m for m in man}
    curated = json.load(open(os.path.join(ROOT, 'catalog', 'club-series.json')))['series']
    def evidence(m):
        a = aid.get(m['manual'], {})
        tc, ab = a.get('tc'), a.get('abs')
        if tc is None: return None, 'its user manual could not be read', {}
        ev = {'tractionControlMentions': tc, 'absMentions': ab, 'snippets': (a['tcSnippets'] + a['absSnippets'])[:2] if 0 < tc + ab <= 2 else []}
        if tc + ab == 0: return True, "iRacing's user manual for it mentions neither traction control nor ABS", ev
        if tc + ab <= 2: return None, "iRacing's user manual mentions traction control or ABS only in passing: unclear", ev
        return False, "iRacing's user manual describes " + ' and '.join(x for x, n in (('traction control', tc), ('ABS', ab)) if n > 2 or (n and tc + ab > 2)), ev
    series, placed, used = [], set(), set()
    for c in curated:
        m = bytitle.get(c.get('manual')) if c.get('manual') else None
        if c.get('manual') and not m: sys.exit(f"no user manual titled {c['manual']}")
        missing = [x for x in c['cars'] if x not in bycar]
        if missing: sys.exit(f"{c.get('name') or c['manual']}: no car {missing} on iRacing's car page")
        analog, basis, ev = evidence(m) if m else (None, 'iRacing publishes no user manual for it', {})
        if c.get('club'):
            note = '' if analog is not False else ' (its user manual disagrees: check)'
            analog, basis = True, "on the club's own car list" + ('; ' + basis if m else '') + note
        members = [bycar[x] for x in c['cars']]
        source = m['title'] if m else (members[0]['name'] if len(members) == 1 else c.get('name'))
        if m: used.add(m['manual'])
        placed.update(c['cars'])
        series.append({'slug': slug(c.get('name') or m['title']), 'name': c.get('name') or m['title'], 'sourceName': source, 'club': bool(c.get('club')),
                       'section': (members[0]['section'] if members else (m['section'] if m else None)), 'analog': analog, 'basis': basis, 'evidence': ev,
                       'manual': m['manual'] if m else None, 'note': c.get('note'),
                       'cars': [{'slug': x['slug'], 'name': x['name'], 'image': x['image'], 'page': x['page']} for x in members]})
    # Every car left over is a series by itself, under iRacing's own name for it, so no car on
    # iRacing's car page is missing from the catalog. Nothing says whether it is analog: no user
    # manual has been matched to it (match one in club-series.json to have its manual read).
    slugs, names = {s['slug'] for s in series}, {s['name'].lower() for s in series}
    for c in cars:
        if c['slug'] in placed: continue
        key = slug(c['name'])
        if key in slugs: key = c['slug'] if c['slug'] not in slugs else c['slug'] + '-car'
        name = c['name'] if c['name'].lower() not in names else c['name'] + ' (car)'
        slugs.add(key); names.add(name.lower()); placed.add(c['slug'])
        series.append({'slug': key, 'name': name, 'sourceName': c['name'], 'club': False, 'section': c['section'], 'analog': None, 'basis': 'iRacing publishes no user manual for it',
                       'evidence': {}, 'manual': None, 'note': None, 'cars': [{'slug': c['slug'], 'name': c['name'], 'image': c['image'], 'page': c['page']}]})
    # A user manual nobody matched to a car is not a series (there is nothing to race): it is named here, to be matched.
    unmatched = [m['title'] for m in man if m['manual'] not in used and m['section'] != 'Other']
    print('user manuals not matched to a car:', '; '.join(unmatched) or 'none')
    assert len({s['slug'] for s in series}) == len(series), 'two series share a slug'
    assert len({s['name'].lower() for s in series}) == len(series), 'two series share a name'
    assert sorted(c['slug'] for s in series for c in s['cars']) == sorted(c['slug'] for c in cars), 'every car is in exactly one series'
    other = []
    json.dump({'generated': 'scripts/catalog/collect.py', 'sources': [SITE + '/cars/', SITE + '/resources/user-manuals/', 'catalog/club-series.json'],
               'series': series, 'otherCars': other}, open(os.path.join(ROOT, 'catalog', 'cars.json'), 'w'), indent=1, ensure_ascii=False)
    # Tracks: one entry per track with each of its layouts; iRacing's own page gives the picture where the names line up.
    words = lambda s: set(re.sub(r'[^a-z0-9 ]', ' ', html.unescape(s).lower()).split()) - {'the', 'at', 'of', 'de', 'circuit', 'raceway', 'speedway', 'international', 'park', 'motor', 'motorsports', 'autodromo', 'autodrome', 'racing', 'grand', 'prix', 'course', 'track', 'sports', 'car'}
    pics = [(words(t['name']), t) for t in tracks]
    out, seen = [], {}
    for r in lay:
        if r['track'].strip().upper() == 'TBD': continue      # Sim Racer Hub's placeholder for a round with no track yet: not a track
        key = slug(r['track'])
        if key not in seen:
            w = words(r['track'])
            best = max(pics, key=lambda p: len(w & p[0]) / max(1, len(w | p[0]))) if w else None
            hit = best[1] if best and w and len(w & best[0]) / len(w | best[0]) >= 0.5 else None
            seen[key] = {'slug': key, 'name': r['track'], 'image': hit['image'] if hit else None, 'page': hit['page'] if hit else None, 'iracingName': hit['name'] if hit else None, 'layouts': []}
            out.append(seen[key])
        lslug = slug(r['config']) if r['config'] else 'only'
        if any(x['slug'] == lslug for x in seen[key]['layouts']): lslug = f"{lslug}-{r['srhConfigId']}"
        seen[key]['layouts'].append({'slug': lslug, 'name': r['config'], 'shortName': r['shortName'], 'type': r['type'], 'lengthMi': r['lengthMi'], 'turns': r['turns'], 'free': r['free'], 'night': r['night'], 'srhConfigId': r['srhConfigId']})
    json.dump({'generated': 'scripts/catalog/collect.py', 'sources': [SRH, SITE + '/tracks/'], 'tracks': out}, open(os.path.join(ROOT, 'catalog', 'tracks.json'), 'w'), indent=1, ensure_ascii=False)
    yes = [s for s in series if s['analog'] is True]
    print(f"series {len(series)}: analog {len(yes)} ({sum(1 for s in yes if s['club'])} on the club list), not analog {sum(1 for s in series if s['analog'] is False)}, unclear {sum(1 for s in series if s['analog'] is None)}; cars in a series {len(placed)}, other cars {len(other)}")
    print(f"tracks {len(out)} with {sum(len(t['layouts']) for t in out)} layouts; with a picture {sum(1 for t in out if t['image'])}")
    print('no picture:', ', '.join(t['name'] for t in out if not t['image'])[:600])
    print('unclear:', '; '.join(s['name'] for s in series if s['analog'] is None))
def images():
    thumb = lambda u: re.sub(r'(?:-\d+x\d+)?(\.\w+)$', r'-350x197\1', u)
    cars = json.load(open(os.path.join(ROOT, 'catalog', 'cars.json'))); tracks = json.load(open(os.path.join(ROOT, 'catalog', 'tracks.json')))
    want = [('cars', c['slug'], c['image']) for s in cars['series'] for c in s['cars']] + [('tracks', t['slug'], t['image']) for t in tracks['tracks'] if t['image']]
    got = size = 0
    for kind, name, url in want:
        d = os.path.join(ROOT, 'static', 'catalog', kind); os.makedirs(d, exist_ok=True)
        f = os.path.join(d, name + '.jpg')
        if not os.path.exists(f):
            for u in (thumb(url), url):
                try: open(f, 'wb').write(get(u)); break
                except Exception: continue
        if os.path.exists(f): got += 1; size += os.path.getsize(f)
    print(f'images {got} of {len(want)}, {size // 1024} KB')
def ttl():
    """catalog/cars.ttl and catalog/tracks.ttl: the same catalog as RDF, each car nested in its series and each layout in its track."""
    q = lambda v: json.dumps(v, ensure_ascii=False)
    cars = json.load(open(os.path.join(ROOT, 'catalog', 'cars.json'))); tracks = json.load(open(os.path.join(ROOT, 'catalog', 'tracks.json')))
    head = lambda what, ns, src: (f"# {what}\n# Generated by scripts/catalog/collect.py: do not edit by hand, run it again.\n# Sources: {', '.join(src)}\n\n"
        f"@prefix arc: <https://analogracingclub.com/ns#> .\n@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .\n@prefix dct: <http://purl.org/dc/terms/> .\n@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .\n{ns}\n\n")
    pic = lambda kind, name: f'"/catalog/{kind}/{name}.jpg"' if os.path.exists(os.path.join(ROOT, 'static', 'catalog', kind, name + '.jpg')) else None
    def block(subject, kind, props, nested_p=None, nested=()):
        lines = [f'    {p} {v}' for p, v in props if v is not None]
        inner = [' [\n' + ' ;\n'.join(f'        {p} {v}' for p, v in n if v is not None) + '\n    ]' for n in nested]
        if inner: lines.append(f'    {nested_p}' + ' ,'.join(inner))
        return f'{subject} a {kind} ;\n' + ' ;\n'.join(lines) + ' .\n\n'
    b = lambda v: None if v is None else ('true' if v else 'false')
    out = head("The club's car catalog: the series a car poll can offer, each with the cars that make it up.", '@prefix series: <https://analogracingclub.com/cars/series/> .', cars['sources'])
    for s in cars['series']:
        out += block('series:' + s['slug'], 'arc:CarSeries', [('rdfs:label', q(s['name'])), ('arc:sourceName', q(s['sourceName'])), ('arc:section', q(s['section']) if s['section'] else None),
            ('arc:analog', b(s['analog'])), ('arc:analogBasis', q(s['basis'])), ('arc:onClubList', b(s['club'])), ('arc:userManual', f"<{s['manual']}>" if s['manual'] else None),
            ('rdfs:comment', q(s['note']) if s['note'] else None)], 'arc:car',
            [[('dct:identifier', q(c['slug'])), ('rdfs:label', q(c['name'])), ('arc:image', pic('cars', c['slug'])), ('arc:sourcePage', f"<{c['page']}>")] for c in s['cars']])
    open(os.path.join(ROOT, 'catalog', 'cars.ttl'), 'w').write(out)
    out = head("The club's track catalog: every current iRacing track, each layout nested in its track.", '@prefix track: <https://analogracingclub.com/tracks/> .', tracks['sources'])
    for t in tracks['tracks']:
        out += block('track:' + t['slug'], 'arc:Track', [('rdfs:label', q(t['name'])), ('arc:image', pic('tracks', t['slug'])), ('arc:sourcePage', f"<{t['page']}>" if t['page'] else None)], 'arc:hasLayout',
            [[('dct:identifier', q(l['slug'])), ('arc:layoutName', q(l['name']) if l['name'] else None), ('arc:shortName', q(l['shortName'])), ('arc:trackType', q(l['type'])),
              ('arc:lengthMiles', q(l['lengthMi']) if l['lengthMi'] is not None else None), ('arc:turnCount', str(l['turns']) if l['turns'] is not None else None),
              ('arc:nightRacing', b(l['night'])), ('arc:freeContent', b(l['free'])), ('arc:srhConfigId', str(l['srhConfigId']))] for l in t['layouts']])
    open(os.path.join(ROOT, 'catalog', 'tracks.ttl'), 'w').write(out)
    print('wrote catalog/cars.ttl and catalog/tracks.ttl')
if __name__ == '__main__':
    {'lists': lists, 'aids': lambda: aids(sys.argv[2:] or None), 'layouts': layouts, 'build': build, 'images': images, 'ttl': ttl}[sys.argv[1]]()
