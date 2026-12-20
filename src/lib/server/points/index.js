// Points formats in the graph: loading the repo's formats into it, and reading
// a format's rules back for processing.
import { graph } from '../graph/index.js';
import { graphs, ids, arc, con, index, triple, ref, int, str, bool, RDF_TYPE, RDFS_LABEL, tail } from '../graph/terms.js';
import { POINTS_FORMATS } from './formats.js';

export const RDFS_COMMENT = 'http://www.w3.org/2000/01/rdf-schema#comment';

/** The kinds of session, as the concept graph names them. */
export const SESSION_KINDS = ['practice', 'warmup', 'qualifying', 'heat', 'feature'];
/** The kinds that are races. */
export const RACE_KINDS = ['heat', 'feature'];

/** One format as triples. Pure. */
export function formatTriples(f) {
  const iri = ids.pointsFormat(f.name, f.version);
  const out = [
    triple(iri, RDF_TYPE, ref(arc('PointsFormat'))),
    triple(iri, RDFS_LABEL, str(f.label)),
    triple(iri, arc('formatVersion'), int(f.version)),
  ];
  if (f.description) out.push(triple(iri, RDFS_COMMENT, str(f.description)));
  if (f.lapLedBonus) out.push(triple(iri, arc('lapLedBonus'), int(f.lapLedBonus)));
  for (const [kind, pays] of Object.entries(f.tables ?? {})) {
    const rule = `${iri}/${kind}`;
    out.push(triple(iri, arc('rule'), ref(rule)), triple(rule, RDF_TYPE, ref(arc('PointsTable'))), triple(rule, arc('sessionKind'), ref(con(kind))));
    // Points for inversion: this table pays only when the race after the session started inverted.
    if (f.forInversion?.includes(kind)) out.push(triple(rule, arc('paidForInversion'), bool(true)));
    pays.forEach((points, i) => {
      const row = `${rule}/${i + 1}`;
      out.push(triple(rule, arc('row'), ref(row)), triple(row, arc('classifiedFinish'), int(i + 1)), triple(row, arc('points'), int(points)));
    });
  }
  for (const kind of f.fieldSize ?? []) {
    const rule = `${iri}/${kind}`;
    out.push(triple(iri, arc('rule'), ref(rule)), triple(rule, RDF_TYPE, ref(arc('FieldSizeScale'))), triple(rule, arc('sessionKind'), ref(con(kind))));
  }
  return out;
}

/** Load the repo's formats into the points formats graph. Putting back an unchanged graph commits nothing. */
export async function loadPointsFormats(formats = POINTS_FORMATS) {
  await graph().putGraph(graphs.pointsFormats, formats.flatMap(formatTriples));
  return formats.length;
}

/**
 * Read formats out of the graph's triples. Pure. Each is
 *   { iri, id, label, description, version, lapLedBonus, tables: { kind: { finish: points } }, fieldSize: [kind], forInversion: [kind] }
 * where `id` is the short form used in forms and URLs, such as "fast-four/v1".
 */
export function readFormats(triples) {
  const g = index(triples);
  return g.typed(arc('PointsFormat')).map((iri) => {
    const tables = {}, fieldSize = [], forInversion = [];
    for (const rule of g.links(iri, arc('rule'))) {
      const kind = tail(g.link(rule, arc('sessionKind')));
      if (g.all(rule, RDF_TYPE).some((o) => o.iri === arc('FieldSizeScale'))) { fieldSize.push(kind); continue; }
      if (g.flag(rule, arc('paidForInversion'))) forInversion.push(kind);
      tables[kind] = Object.fromEntries(g.links(rule, arc('row')).map((row) => [g.number(row, arc('classifiedFinish')), g.number(row, arc('points'))]));
    }
    return {
      iri, id: iri.split('/points-format/')[1], label: g.text(iri, RDFS_LABEL), description: g.text(iri, RDFS_COMMENT),
      version: g.number(iri, arc('formatVersion')), lapLedBonus: g.number(iri, arc('lapLedBonus')) ?? 0, tables, fieldSize, forInversion,
    };
  }).sort((a, b) => a.id.localeCompare(b.id));
}

/** Every format in the graph. */
export const listPointsFormats = async () => readFormats(await graph().getGraph(graphs.pointsFormats));

/** How many qualifying places a format pays: four under the Fast Four format, none where qualifying pays nothing. */
export const qualifyingPlaces = (format) => Object.keys(format?.tables?.qualifying ?? {}).length;
